"""PilotSuite application service and deterministic processing loop."""

from __future__ import annotations

import asyncio
import logging
import sqlite3
from datetime import UTC, datetime
from dataclasses import replace
from typing import Any

from pilotsuite import ARCHITECTURE_VERSION, READ_ONLY_RELEASE, VERSION
from pilotsuite.core.audit import AuditLog
from pilotsuite.core.plans import PlanStore
from pilotsuite.core.settings import Settings
from pilotsuite.core.presence_kernel import timestamp
from pilotsuite.core.selections import SelectionStore, InvalidSelection, SelectionConflict
from pilotsuite.core.zones import ZoneStore
from pilotsuite.core.context import ContextStore
from pilotsuite.core.attribution import EventAttribution
from pilotsuite.domain.context import context_summary
from pilotsuite.domain.models import Mood, Neuron, Suggestion
from pilotsuite.domain.moods import calculate_moods
from pilotsuite.domain.neurons import build_neurons
from pilotsuite.domain.synapses import RULESET_VERSION, build_suggestions
from pilotsuite.ha.client import HomeAssistantClient, HomeAssistantError
from pilotsuite.ha.world import WorldModel


LOGGER = logging.getLogger(__name__)


def apply_role_overrides(neurons, roles):
    """Apply only explicit semantic role assignments; never infer helper meaning."""
    presence_helpers = set(roles.get('presence', []))
    return [
        replace(n, kind='presence') if n.entity_id in presence_helpers and n.kind == 'input_boolean' else n
        for n in neurons
    ]


from .organization_service import OrganizationServiceMixin


from .shadow_service import PresenceShadowServiceMixin
from .zone_presence_service import ZonePresenceServiceMixin


class PilotSuiteService(OrganizationServiceMixin, PresenceShadowServiceMixin, ZonePresenceServiceMixin):
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.audit = AuditLog(settings.data_dir, settings.audit_retention)
        self.selections = SelectionStore(settings.data_dir)
        self.zones = ZoneStore(self.selections)
        self.context = ContextStore(self.selections)
        self.plans = PlanStore(settings.data_dir, self.audit, self.context)
        self.attribution = EventAttribution()
        self._learning_sources = {}
        self._learning_projection = None
        self._shadow_init()
        self._zone_presence_init()
        self._presence_runtime_enabled: set[str] = set()
        self._presence_runtime: dict[str, dict[str, Any]] = {}
        self._presence_runtime_lock = asyncio.Lock()
        self._history_lock = asyncio.Lock()
        self._automation_review_lock = asyncio.Lock()
        self._zone_results: list[dict[str, Any]] = []
        self.world = WorldModel()
        self.client = HomeAssistantClient(
            settings.ha_ws_url, settings.supervisor_token,
            read_only=settings.canonical_build or settings.local_test_build,
        )
        self._stop = asyncio.Event()
        self._refresh_lock = asyncio.Lock()
        from .core.brain_live_signals import LiveSignals
        self.brain_live_signals = LiveSignals()
        self.native_capture = None
        self.routine_capture = None
        self._projection_lock = asyncio.Lock()
        self._tasks: list[asyncio.Task[Any]] = []
        self._connected = False
        self._rescue_error = None
        self._stream_connected = False
        self._last_error: str | None = None
        self._last_refresh_at: str | None = None
        self._scope: dict[str, Any] = {}
        self._selection_summary: dict[str, Any] = {}
        self._neurons: list[Neuron] = []
        self._moods: list[Mood] = []
        self._suggestions: list[Suggestion] = []

    async def compare_automations(self, zone_id, draft_id, payload, *, inspection=False):
        from pilotsuite.domain.automation_review import reference_review
        expected = {'revision', 'zone_revision'} | ({'automation_id', 'previous_fingerprint'} if inspection else set())
        if (not isinstance(payload, dict) or set(payload) != expected
                or any(type(payload[k]) is not int for k in ('revision','zone_revision'))):
            raise InvalidSelection('Draft revision and zone_revision required')
        if inspection:
            import re
            if (not isinstance(payload['automation_id'],str) or len(payload['automation_id'])>255
                    or not re.fullmatch(r'automation\.[a-z0-9_]+',payload['automation_id'])
                    or (payload['previous_fingerprint'] is not None and
                        (not isinstance(payload['previous_fingerprint'],str) or not re.fullmatch(r'[0-9a-f]{64}',payload['previous_fingerprint'])))):
                raise InvalidSelection('Invalid selected automation or fingerprint')
        if self._automation_review_lock.locked():
            raise HomeAssistantError('An automation lookup is already running')
        async with self._automation_review_lock:
            async def basis():
                inventory = await self.selection_inventory(zone_id)
                drafts = await self.plans.drafts(zone_id, inventory)
                draft = next((d for d in drafts if d['id'] == draft_id), None)
                if not draft: raise InvalidSelection('Unknown draft in this zone')
                if draft['revision'] != payload['revision'] or inventory['revision'] != payload['zone_revision']:
                    raise SelectionConflict('Draft or zone changed; reload before comparison')
                if (draft['source_status'] != 'current' or draft['unavailable_targets']
                        or not draft['fields']['target_ids']):
                    raise InvalidSelection('Review current pattern and confirmed targets first')
                return draft
            async with self._projection_lock:
                draft = await basis()
            entities = sorted(set(draft['fields']['target_ids']) | set(draft['current_pattern']['sources']))
            # Network I/O never blocks the projection/learning lock.
            relations = await self.client.related_automations(entities)
            if inspection:
                if not any(payload['automation_id'] in ids for ids in relations.values()):
                    raise SelectionConflict('Selected automation no longer matches; repeat reference review')
                from pilotsuite.domain.automation_inspection import inspect_automation
                config = await self.client.automation_config(payload['automation_id'])
                detail = inspect_automation(config,draft,payload['automation_id'],payload['previous_fingerprint'])
                del config
            async with self._projection_lock:
                current = await basis()
                if current['current_pattern']['sources'] != draft['current_pattern']['sources']:
                    raise SelectionConflict('Pattern sources changed during comparison; retry')
                report = reference_review(current, payload['zone_revision'], relations)
                if inspection: report['inspection'] = detail
                from pilotsuite.core.review_compass import with_automation_review
                report['review_compass'] = with_automation_review(current['review_compass'], current, report)
                return report

    async def import_existing_automation(self, zone_id, automation_id, zone_revision):
        """Explicit transient read; shares review concurrency and no HA writes."""
        import re
        from pilotsuite.core.automation_import import import_automation
        if (not isinstance(automation_id, str) or len(automation_id) > 255
                or not re.fullmatch(r'automation\.[a-z0-9_]+', automation_id)
                or type(zone_revision) is not int or zone_revision < 0):
            raise InvalidSelection('Valid automation_id and zone_revision required')
        if self._automation_review_lock.locked():
            raise HomeAssistantError('An automation lookup is already running')
        async with self._automation_review_lock:
            async with self._projection_lock:
                inventory = await self.selection_inventory(zone_id)
                if inventory['revision'] != zone_revision:
                    raise SelectionConflict('Zone changed; reload before importing automation')
                inventory_ids = {i['entity_id'] for i in inventory['items']}
            config = await self.client.automation_config(automation_id)
            result = import_automation(automation_id, config, zone_id=zone_id,
                                       zone_revision=zone_revision, inventory_ids=inventory_ids)
            async with self._projection_lock:
                current = await self.selection_inventory(zone_id)
                if (current['revision'] != zone_revision or
                        {i['entity_id'] for i in current['items']} != inventory_ids):
                    raise SelectionConflict('Zone changed during automation import; retry')
                return result

    async def inspect_existing_helpers(self, zone_id, revision):
        from pilotsuite.core.helper_inspection import SIMPLE_HELPERS, candidates, inspect
        if type(revision) is not int or revision < 0:
            raise InvalidSelection('Zonenrevision erforderlich')
        if self._automation_review_lock.locked():
            raise HomeAssistantError('Eine Bestandsprüfung läuft bereits')
        async with self._automation_review_lock:
            async with self._projection_lock:
                inventory = await self.selection_inventory(zone_id)
                if inventory['revision'] != revision:
                    raise SelectionConflict('Zone geändert; neu laden')
                config = await self.context.get(zone_id)
                from .core.organization import binding_view
                bindings = binding_view(config, await self.world.organization_catalog())
                rows = candidates(inventory, await self.world.helper_registry(), bindings)
            collections = {}
            try:
                async with asyncio.timeout(60):
                    for platform in sorted({r['platform'] for r in rows} & SIMPLE_HELPERS):
                        collections[platform] = await self.client.helper_collection(platform)
            except TimeoutError as exc:
                raise HomeAssistantError('Helferprüfung hat zu lange gedauert') from exc
            async with self._projection_lock:
                current = await self.selection_inventory(zone_id)
                if (current['revision'] != revision or
                        candidates(current, await self.world.helper_registry(), binding_view(await self.context.get(zone_id), await self.world.organization_catalog())) != rows):
                    raise SelectionConflict('Bestand während der Prüfung geändert; neu laden')
                return {'zone_id': zone_id, 'revision': revision, 'items': inspect(rows, collections, config['roles']),
                        'scope': 'helpers_in_zone_inventory_and_explicit_bindings', 'persisted': False,
                        'ha_execution': False, 'checked_at': datetime.now(UTC).isoformat()}

    async def provision_helper(self, zone_id, payload):
        """Execute one explicit timer transaction with before-image and independent read-back."""
        from pilotsuite.core.foundation import build_foundation
        from pilotsuite.core.provisioning import provision_request, desired_helper, exact_timer
        if self._automation_review_lock.locked():
            raise HomeAssistantError("Eine Bestandsprüfung oder Bereitstellung läuft bereits")
        async with self._automation_review_lock:
            async with self._projection_lock:
                inventory = await self.selection_inventory(zone_id)
                report = await self.context.report(zone_id)
                report["effective_roles"] = report["config"]["roles"]
                from .core.organization import binding_view
                report["organization"] = binding_view(report["config"], await self.world.organization_catalog()) if "organization" in report["config"] else None
                foundation = build_foundation(inventory, report)
                request = provision_request(inventory, foundation, payload)
                domain, key = request.helpers[0]
                helper = desired_helper(foundation, domain, key)
            before = await self.client.helper_collection(domain)
            existing = [row for row in before if row.get("id") == key]
            if len(existing) > 1:
                raise SelectionConflict("Helferbestand ist nicht eindeutig; keine Änderung")
            if existing:
                if not exact_timer(existing[0], helper):
                    raise SelectionConflict("Vorhandener Helfer mit dieser ID weicht ab; keine Übernahme")
                txid = await self.plans.helper_transaction("verified_reuse",
                    {"outcome":"verified","zone_id":zone_id,"revision":request.revision,
                     "domain":domain,"key":key,"preexisting":True})
                return {"transaction_id":txid,"state":"verified_reuse","entity_id":f"{domain}.{key}",
                        "created":False,"verified":True}
            txid = await self.plans.helper_transaction("approved",
                {"outcome":"pending","zone_id":zone_id,"revision":request.revision,
                 "domain":domain,"key":key,"before_count":len(before)})
            async with self._projection_lock:
                current = await self.selection_inventory(zone_id)
                if current["revision"] != request.revision:
                    await self.plans.helper_transaction("aborted",
                        {"outcome":"conflict","reason":"zone_revision_changed"},txid)
                    raise SelectionConflict("Zone changed before helper creation; reload")
            create_confirmed = False
            try:
                await self.client.helper_create_timer(key=key,name=helper["name"],
                    duration=helper["config"]["duration"],restore=helper["config"]["restore"])
                create_confirmed = True
            except HomeAssistantError:
                pass
            after = await self.client.helper_collection(domain)
            matches = [row for row in after if row.get("id") == key]
            if len(matches) == 1 and exact_timer(matches[0], helper):
                async with self._projection_lock:
                    current = await self.selection_inventory(zone_id)
                    zone_current = current["revision"] == request.revision
                await self.plans.helper_transaction("applied",
                    {"outcome":"verified","zone_id":zone_id,"revision":request.revision,
                     "domain":domain,"key":key,"created":True,
                     "create_response_confirmed":create_confirmed,"zone_revision_current":zone_current},txid)
                return {"transaction_id":txid,"state":"created_verified" if zone_current else "created_zone_changed",
                        "entity_id":f"{domain}.{key}","created":True,"verified":True,
                        "zone_revision_current":zone_current}
            if create_confirmed and len(matches) == 1:
                try:
                    await self.client.helper_delete_timer(key)
                    rollback = await self.client.helper_collection(domain)
                    removed = not any(row.get("id") == key for row in rollback)
                except HomeAssistantError:
                    removed = False
                await self.plans.helper_transaction("verification_failed",
                    {"outcome":"rolled_back" if removed else "manual_recovery_required",
                     "zone_id":zone_id,"domain":domain,"key":key},txid)
                if removed:
                    raise HomeAssistantError("Timer verification failed; created helper was rolled back")
            await self.plans.helper_transaction("unknown_outcome",
                {"outcome":"manual_recovery_required","zone_id":zone_id,"domain":domain,"key":key,
                 "create_response_confirmed":create_confirmed},txid)
            raise HomeAssistantError("Timer outcome is not safely resolved; no automatic retry or delete")

    async def presence_adoption_review(self, zone_id, payload):
        """Fresh structural review of existing HA automations touching the presence runtime."""
        from pilotsuite.core.presence_adoption import adoption_targets, adoption_plan, validate_automation_ids
        from pilotsuite.domain.automation_inspection import inspect_automation
        if not isinstance(payload,dict) or set(payload)!={"revision"} or type(payload["revision"]) is not int:
            raise InvalidSelection("revision required")
        _, config, _, _ = await self._organization_basis(zone_id, payload["revision"])
        if any(config.get("organization", {}).get("assignments", {}).get(role)
               for role in ("presence_status", "presence_timer", "presence_output", "presence_automations")):
            return await self._zone_existing_adoption_review(zone_id, payload["revision"])
        if self._automation_review_lock.locked(): raise HomeAssistantError("An automation review is already running")
        async with self._automation_review_lock:
            runtime=await self.presence_runtime(zone_id)
            if runtime["revision"]!=payload["revision"]: raise SelectionConflict("Zone changed; reload adoption review")
            refs=adoption_targets(runtime)
            if not runtime.get("owner") or not runtime.get("raw_sources") or not runtime.get("timer"):
                raise InvalidSelection("Complete presence owner, raw sources and timer before adoption review")
            relations=await self.client.related_automations(refs)
            ids=validate_automation_ids(sorted({a for values in relations.values() for a in values}))
            inspections=[]
            synthetic={"current_pattern":{"sources":runtime["raw_sources"]},
                       "fields":{"target_ids":[runtime["owner"],runtime["timer"]]}}
            for automation_id in ids:
                config=await self.client.automation_config(automation_id)
                inspections.append(inspect_automation(config,synthetic,automation_id,None))
            current=await self.presence_runtime(zone_id)
            if current["revision"]!=payload["revision"] or adoption_targets(current)!=refs:
                raise SelectionConflict("Presence basis changed during review; retry")
            result=adoption_plan(zone_id,payload["revision"],current,inspections)
            await self.plans.helper_transaction("presence_adoption_review",
                {"outcome":"reviewed","zone_id":zone_id,"revision":payload["revision"],
                 "fingerprint":result["fingerprint"],"related":result["summary"]["related"],
                 "conflicts":result["summary"]["conflicts"]})
            return result

    async def presence_runtime(self, zone_id):
        async with self._projection_lock:
            inventory=await self.selection_inventory(zone_id);cfg=await self.context.get(zone_id)
            roles=cfg.get("roles",{});raw=[e for e in roles.get("presence",[]) if not e.startswith("input_boolean.")]
            owners=[e for e in roles.get("presence",[]) if e.startswith("input_boolean.")]
            from pilotsuite.core.foundation import build_foundation
            foundation=build_foundation(inventory,{"effective_roles":roles,"config":cfg})
            timer=next((f"timer.{h['key']}" for h in foundation.get("helper_plan",[]) if h.get("domain")=="timer"),None)
            state=dict(self._presence_runtime.get(zone_id,{}))
            checkpoint=await self.context.presence_checkpoint(zone_id)
            return {"zone_id":zone_id,"revision":inventory["revision"],"enabled":zone_id in self._presence_runtime_enabled,
                "owner":owners[0] if len(owners)==1 else None,"raw_sources":raw,"timer":timer,
                "state":state.get("state","disabled" if zone_id not in self._presence_runtime_enabled else "unknown"),
                "reason":state.get("reason","not_evaluated"),"last_evaluated_at":state.get("at"),
                "kernel_checkpoint":checkpoint,
                "execution":{"allowed":zone_id in self._presence_runtime_enabled and len(owners)==1 and bool(raw) and bool(timer)}}

    async def presence_replay(self, zone_id, payload):
        """Replay one allowlisted synthetic scenario; no HA read, write or persistence."""
        from pilotsuite.core.presence_kernel import SCENARIOS, replay_scenario
        if (not isinstance(payload,dict) or set(payload)!={"revision","scenario"}
                or type(payload["revision"]) is not int or not isinstance(payload["scenario"],str)
                or payload["scenario"] not in SCENARIOS):
            raise InvalidSelection("revision and an allowed synthetic scenario required")
        async with self._projection_lock:
            inventory=await self.selection_inventory(zone_id)
            if inventory["revision"]!=payload["revision"]:
                raise SelectionConflict("Zone changed; reload presence replay")
            cfg=await self.context.get(zone_id)
            source_count=len(cfg.get("roles",{}).get("presence",[]))
        return {"schema":"pilotsuite-presence-replay-v1","zone_id":zone_id,
                "revision":payload["revision"],"configured_source_count":source_count,
                "scenario":replay_scenario(payload["scenario"]),"persisted":False,
                "execution":{"allowed":False,"reason":"synthetic_replay_only","actions":[]}}

    async def lighting_preview(self, zone_id, payload):
        """Preview one allowlisted synthetic light scenario; never read or write HA."""
        from pilotsuite.core.lighting_policy import PREVIEW_SCENARIOS, replay_lighting_scenario
        from pilotsuite.core.lighting_decision import usable_lighting_sources
        if (not isinstance(payload, dict) or set(payload) != {"revision", "scenario"}
                or type(payload["revision"]) is not int
                or not isinstance(payload["scenario"], str)
                or payload["scenario"] not in PREVIEW_SCENARIOS):
            raise InvalidSelection("revision and an allowed synthetic lighting scenario required")
        async with self._projection_lock:
            inventory = await self.selection_inventory(zone_id)
            if inventory["revision"] != payload["revision"]:
                raise SelectionConflict("Zone changed; reload lighting preview")
            cfg = await self.context.get(zone_id)
            roles = cfg.get("roles", {})
            by_id = {row.get("entity_id"): row for row in inventory.get("items", [])}
            zone = next((row for row in self._zone_results if row.get("zone_id") == zone_id), {})
            def source_count(role):
                configured = roles.get(role, [])
                usable = usable_lighting_sources(role, configured, by_id, zone.get("summary", {}))
                return {"configured": len(configured), "currently_usable": len(usable)}
            inputs = {role: source_count(role)
                      for role in ("light", "illuminance", "daylight_binary")}
        return {"schema": "pilotsuite-lighting-preview-v1", "zone_id": zone_id,
                "revision": payload["revision"], "configured_target_count": inputs["light"]["configured"],
                "configured_reference_count": (inputs["illuminance"]["configured"]
                                               + inputs["daylight_binary"]["configured"]),
                "zone_inputs": inputs,
                "daylight_basis": {
                    "kind": "synthetic_outdoor_lux",
                    "household_measurements_used": False,
                    "configured_daylight_reference_confirmed": False,
                    "reason": "no_explicit_outdoor_daylight_provenance"},
                "scenario": replay_lighting_scenario(payload["scenario"]), "persisted": False,
                "execution": {"allowed": False, "reason": "synthetic_preview_only", "actions": []}}

    async def lighting_decision(self, zone_id, payload):
        """Read current canonical inputs and related HA logic without persistence or control."""
        from pilotsuite.core.lighting_decision import build_lighting_decision
        from pilotsuite.core.presence_adoption import validate_automation_ids
        from pilotsuite.domain.automation_inspection import inspect_automation
        if (not isinstance(payload, dict) or set(payload) != {"revision"}
                or type(payload["revision"]) is not int):
            raise InvalidSelection("revision required")
        if self._automation_review_lock.locked():
            raise HomeAssistantError("An automation review is already running")

        async def basis():
            inventory = await self.selection_inventory(zone_id)
            if inventory["revision"] != payload["revision"]:
                raise SelectionConflict("Zone changed; reload lighting decision")
            cfg = await self.context.get(zone_id)
            saved_roles = cfg.get("roles", {})
            roles = {key: list(saved_roles.get(key, []))
                     for key in ("light", "illuminance", "daylight_binary", "presence", "atmosphere")}
            origins = {key: "explicit" for key in roles}
            relevant = [row for row in inventory.get("items", [])
                        if row.get("decision") == "relevant"]
            for key in ("light", "illuminance", "daylight_binary"):
                if key in saved_roles:
                    continue
                candidates = sorted(row["entity_id"] for row in relevant
                                    if row.get("suggested_role") == key)
                roles[key] = candidates if key == "light" or len(candidates) == 1 else []
                origins[key] = "derived"
            zone = next((row for row in self._zone_results if row.get("zone_id") == zone_id), {})
            status = await self.status()
            refs = sorted({entity_id for values in roles.values() for entity_id in values})
            return inventory, roles, origins, zone.get("summary", {}), status["ready"], refs

        async with self._automation_review_lock:
            async with self._projection_lock:
                inventory, roles, origins, summary, ready, refs = await basis()
            relations = {}
            for offset in range(0, len(refs), 40):
                relations.update(await self.client.related_automations(refs[offset:offset + 40]))
            ids = validate_automation_ids(sorted({automation for values in relations.values()
                                                  for automation in values}))
            draft = {"current_pattern": {"sources": sorted(set(
                        roles["illuminance"] + roles["daylight_binary"] +
                        roles["presence"] + roles["atmosphere"]))},
                     "fields": {"target_ids": roles["light"]}}
            inspections = []
            try:
                async with asyncio.timeout(60):
                    for automation_id in ids:
                        config = await self.client.automation_config(automation_id)
                        inspections.append(inspect_automation(config, draft, automation_id, None))
            except TimeoutError as exc:
                raise HomeAssistantError("Lighting automation review timed out") from exc
            async with self._projection_lock:
                current_inventory, current_roles, current_origins, current_summary, current_ready, current_refs = await basis()
                if current_roles != roles or current_origins != origins or current_refs != refs:
                    raise SelectionConflict("Lighting sources changed during review; retry")
                return build_lighting_decision(
                    zone_id=zone_id, revision=payload["revision"], roles=current_roles,
                    inventory=current_inventory, summary=current_summary,
                    transport_ready=current_ready, inspections=inspections,
                    role_origins=current_origins)

    async def configure_presence_runtime(self, zone_id, payload):
        if isinstance(payload, dict) and payload.get("enabled") is True:
            raise InvalidSelection("Steuerungsübernahme gesperrt: Timer-Ereignisse und bestehende Zuständigkeiten müssen vor Aktivierung separat abgenommen werden. Bestand & Ordnung bleibt nutzbar.")
        if (not isinstance(payload,dict) or set(payload)!={"revision","enabled","confirm"}
                or type(payload["enabled"]) is not bool or payload["confirm"] is not True):
            raise InvalidSelection("revision, enabled and explicit confirm required")
        async with self._projection_lock:
            inventory=await self.selection_inventory(zone_id)
            if inventory["revision"]!=payload["revision"]: raise SelectionConflict("Zone changed; reload presence runtime")
            cfg=await self.context.get(zone_id);roles=cfg.get("roles",{})
            raw=[e for e in roles.get("presence",[]) if not e.startswith("input_boolean.")]
            owners=[e for e in roles.get("presence",[]) if e.startswith("input_boolean.")]
            if payload["enabled"] and (len(owners)!=1 or not raw):
                raise InvalidSelection("Presence runtime requires exactly one logical owner and at least one raw source")
            (self._presence_runtime_enabled.add if payload["enabled"] else self._presence_runtime_enabled.discard)(zone_id)
        await self.audit.append("presence.runtime_configured",details={"zone_id":zone_id,"enabled":payload["enabled"]})
        if payload["enabled"]: await self._reconcile_presence_zone(zone_id,"explicit_enable")
        else: self._presence_runtime[zone_id]={"state":"disabled","reason":"explicit_disable","at":datetime.now(UTC).isoformat()}
        return await self.presence_runtime(zone_id)

    async def _reconcile_presence_zone(self, zone_id, reason, *, pulse=False, restart=False):
        if zone_id not in self._presence_runtime_enabled or not self._connected or not self._stream_connected: return
        async with self._presence_runtime_lock:
            async with self._projection_lock:
                inventory=await self.selection_inventory(zone_id);cfg=await self.context.get(zone_id);roles=cfg.get("roles",{})
                raw=[e for e in roles.get("presence",[]) if not e.startswith("input_boolean.")]
                owners=[e for e in roles.get("presence",[]) if e.startswith("input_boolean.")]
                from pilotsuite.core.foundation import build_foundation
                foundation=build_foundation(inventory,{"effective_roles":roles,"config":cfg})
                timer=next((f"timer.{h['key']}" for h in foundation.get("helper_plan",[]) if h.get("domain")=="timer"),None)
                scope=await self.world.scope(tuple(),tuple(raw+owners+([timer] if timer else [])))
                entities={i["entity_id"]:i for i in scope["entities"]}
                states={entity_id:item["state"].get("state") for entity_id,item in entities.items()};revision=inventory["revision"]
            if len(owners)!=1 or not raw or not timer or timer not in states:
                self._presence_runtime[zone_id]={"state":"unknown","reason":"runtime_prerequisite_missing","at":datetime.now(UTC).isoformat()};return
            from pilotsuite.core.presence_kernel import advance_presence
            continuous=[]
            for entity_id in raw:
                item=entities.get(entity_id,{})
                value=states.get(entity_id)
                device_class=(item.get("state",{}).get("attributes") or {}).get("device_class")
                # Motion is edge evidence.  Its current "on" value is not replayed as
                # a fresh pulse after restart; only the accepted event can renew grace.
                if device_class=="motion":
                    continuous.append("off" if value in {"on","off"} else "unknown")
                else:
                    continuous.append(value if value in {"on","off"} else "unknown")
            previous=await self.context.presence_checkpoint(zone_id)
            transition=advance_presence(previous,continuous=continuous,pulse=pulse,
                restart=restart,now=datetime.now(UTC).timestamp())
            async with self._projection_lock:
                if (await self.selection_inventory(zone_id))["revision"]!=revision:return
            try:
                for action in transition.proposed_actions:
                    if action=="timer.start": await self.client.call_bounded_service("timer","start",timer)
                    elif action=="timer.cancel": await self.client.call_bounded_service("timer","cancel",timer)
                    elif action=="owner.on" and states.get(owners[0])!="on":
                        await self.client.call_bounded_service("input_boolean","turn_on",owners[0])
                    elif action=="owner.off" and states.get(owners[0])!="off":
                        await self.client.call_bounded_service("input_boolean","turn_off",owners[0])
            except HomeAssistantError:
                self._presence_runtime[zone_id]={"state":"unknown","reason":"write_outcome_unknown","at":datetime.now(UTC).isoformat()};return
            try:
                checkpoint=await self.context.save_presence_checkpoint(zone_id,revision,transition.checkpoint)
            except SelectionConflict:
                self._presence_runtime[zone_id]={"state":"unknown","reason":"zone_changed_during_reconcile","at":datetime.now(UTC).isoformat()};return
            self._presence_runtime[zone_id]={"state":checkpoint["state"],"reason":checkpoint["reason"],"at":datetime.now(UTC).isoformat()}
            await self.audit.append("presence.reconciled",details={"zone_id":zone_id,"state":checkpoint["state"],"reason":checkpoint["reason"],"trigger":reason})

    @staticmethod
    def _recent_versions():
        from pilotsuite.core.maintenance import release_history
        return [{k: row[k] for k in ('version', 'date', 'running')} for row in release_history()]

    async def maintenance(self):
        from pilotsuite.core.maintenance import BACKUP_PATH, HELPERS_PATH, release_history
        from pilotsuite.core.settings import _read_options
        from pilotsuite.styx_assist_api import assist_setup_summary
        status = await self.status()
        try:
            points = await self.plans.savepoints()
            point_error = False
        except (OSError, InvalidSelection):
            points, point_error = [], True
        return {"version": VERSION, "rescue_mode": self._rescue_error is not None,
                "release_history": release_history(), "history_kind": "bundled_release_notes",
                "update": status['app_update'],
                "savepoints": points, "savepoint_error": point_error,
                "native": {"app": status['app_update']['app_path'], "backups": BACKUP_PATH, "helpers": HELPERS_PATH},
                "bootstrap": {"option": "golden_zone_area_ids", "applies": "first_start_only"},
                "assist_setup": assist_setup_summary(_read_options(self.settings.options_path)),
                "operating_options": {
                    "log_level": self.settings.log_level,
                    "refresh_interval_seconds": self.settings.refresh_interval_seconds,
                    "audit_retention": self.settings.audit_retention,
                },
                "ha_execution": False}

    async def start(self) -> None:
        try:
            await self.selections.initialize()
            await self.zones.bootstrap(self.settings.golden_zone_area_ids)
        except (sqlite3.DatabaseError, RuntimeError) as exc:
            # Keep a narrow recovery UI available; never replace a broken/newer DB.
            self._rescue_error = type(exc).__name__
            LOGGER.error("Local database unavailable; recovery UI only (%s)", self._rescue_error)
            return
        await self.client.start()
        await self.audit.append(
            "runtime.start",
            details={
                "version": VERSION,
                "architecture": ARCHITECTURE_VERSION,
                "read_only": READ_ONLY_RELEASE,
            },
        )
        try:
            await self.refresh(reason="startup")
        except Exception as exc:
            self._last_error = str(exc)
            LOGGER.warning("Initial Home Assistant snapshot failed: %s", exc)
            await self.audit.append(
                "ha.snapshot",
                outcome="degraded",
                details={"reason": "startup", "error": type(exc).__name__},
            )
        self._tasks = [
            asyncio.create_task(self.client.listen(
                self._on_state_change,
                self._stop,
                self._on_connection,
                self._on_service_call,
            )),
            asyncio.create_task(self._refresh_loop()),
            asyncio.create_task(self._shadow_loop()),
            asyncio.create_task(self._zone_presence_loop()),
            asyncio.create_task(self._zone_history_loop()),
            *([asyncio.create_task(self._routine_capture_loop())] if self.routine_capture is not None else []),
        ]

    async def close(self) -> None:
        if self.routine_capture is not None:
            await self.routine_capture.disconnected(datetime.now(UTC).timestamp())
        if self.native_capture is not None:
            self.native_capture.disconnect()
        self._stop.set()
        for task in self._tasks:
            task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        await self.client.close()
        await self.audit.append("runtime.stop")

    async def refresh(self, *, reason: str, stream_resync: bool = False) -> dict[str, Any]:
        async with self._refresh_lock, self._projection_lock:
            try:
                snapshot = await self.client.snapshot()
                await self.world.replace(snapshot)
                self._connected = True
                self._last_error = None
                self._last_refresh_at = datetime.now(UTC).isoformat()
                if stream_resync:
                    self._stream_connected = True
                await self._derive()
                await self._shadow_tick_locked()
                summary = await self.world.summary()
                state = await self.status()
                LOGGER.info("Readiness ready=%s stream=%s snapshot_fresh=%s zone_resolved=%s capabilities=%s",
                            state["ready"], self._stream_connected,
                            state["home_assistant"]["snapshot_fresh"], state["golden_zone"]["resolved"],
                            {key: value["status"] for key, value in state["capabilities"].items()})
                await self.audit.append(
                    "ha.snapshot",
                    details={"reason": reason, "summary": summary},
                )
                return summary
            except Exception as exc:
                self._connected = False
                if stream_resync:
                    self._stream_connected = False
                self._last_error = str(exc)
                await self._derive()
                raise

    def _snapshot_fresh(self, now):
        stamp = timestamp(self._last_refresh_at)
        return bool(stamp is not None and type(now) in (int, float) and
                    0 <= now-stamp <= max(60, self.settings.refresh_interval_seconds * 2))

    def _presence_inputs_fresh(self, now):
        return bool(self._connected and self._stream_connected and self._snapshot_fresh(now))

    async def status(self) -> dict[str, Any]:
        fresh = self._snapshot_fresh(datetime.now(UTC).timestamp())
        missing_kinds = [kind for kind in ('humidity', 'temperature')
                         if not any(n.kind == kind and n.quality == 'good' and n.value is not None for n in self._neurons)]
        ready = bool(self._connected and self._stream_connected and fresh)
        zone_resolved = bool(self._zone_results and not self._scope.get('missing_area_ids')
                             and (self._scope.get('resolved_area_ids') or self._scope.get('entities')))
        capabilities = {}
        for name, kinds in (("temperature", {"temperature"}), ("humidity", {"humidity"}),
                            ("motion", {"motion"}), ("presence", {"occupancy", "presence"}),
                            ("light", {"light"}), ("illuminance", {"illuminance"})):
            members = [n for n in self._neurons if n.kind in kinds]
            valid = [n for n in members if n.quality == "good" and n.value is not None]
            state = "not_present" if not members else "unavailable" if not valid else "partial" if len(valid) != len(members) else "available"
            capabilities[name] = {"status": state, "entity_count": len(members), "valid_count": len(valid)}
        return {
            "ready": ready,
            "rescue_mode": self._rescue_error is not None,
            "capabilities": capabilities,
            "selection": self._selection_summary,
            "version": VERSION,
            "architecture": ARCHITECTURE_VERSION,
            "mode": "presence_adoption_review",
            "app_update": await self.world.maintenance_update(fresh=ready, local_test_build=self.settings.local_test_build,
                                                              canonical_build=self.settings.canonical_build),
            "recent_versions": self._recent_versions(),
            "home_assistant": {
                "connected": self._connected,
                "event_stream_connected": self._stream_connected,
                "snapshot_fresh": fresh,
                "last_refresh_at": self._last_refresh_at if isinstance(self._last_refresh_at, str) else None,
                "last_error": self._last_error,
            },
            "golden_zone": {
                "requested_area_ids": self._scope.get('requested_area_ids', list(self.settings.golden_zone_area_ids)),
                "resolved_area_ids": self._scope.get("resolved_area_ids", []),
                "missing_area_ids": self._scope.get("missing_area_ids", []),
                "entity_count": len(self._scope.get("entities", [])),
                "missing_required_kinds": missing_kinds,
                "resolved": zone_resolved,
            },
            "habitus": {
                "neuron_count": len(self._neurons),
                "mood_count": len(self._moods),
                "suggestion_count": len(self._suggestions),
                "ruleset": RULESET_VERSION,
                "learning_runtime": self._learning_runtime_status(ready),
            },
        }

    def _learning_runtime_status(self, ready):
        # Only the last completed local projection; no new HA or storage reads.
        if self._learning_projection is None:
            return {"status": "not_projected" if ready else "disconnected", "profiles": None}
        profiles = dict(self._learning_projection)
        state = ("disconnected" if not ready else
                 "no_profiles" if not profiles['total'] else
                 "not_enabled" if not profiles['learning_enabled'] else
                 "no_source" if not profiles['with_source'] else
                 "collecting")
        return {"status": state, "profiles": profiles}

    async def golden_zone(self) -> dict[str, Any]:
        return {
            **self._scope,
            "neurons": [item.to_dict() for item in self._neurons],
        }

    async def selection_inventory(self, area_id: str, *, bootstrap=True) -> dict[str, Any]:
        if bootstrap:
            await self.zones.bootstrap(self.settings.golden_zone_area_ids)
        definition = next((z for z in await self.zones.list() if z['zone_id'] == area_id), None)
        if definition is None:
            raise InvalidSelection("unknown Habitus zone")
        scope = await self.world.scope(tuple(definition['area_ids']), tuple(definition['extra_entity_ids']))
        stored = await self.selections.get(area_id)
        items = []
        for item in scope["entities"]:
            entity_id = item["entity_id"]
            registry = item["registry"]
            attributes = item["state"].get("attributes", {})
            attributes = attributes if isinstance(attributes, dict) else {}
            domain = entity_id.split(".", 1)[0]
            kind = attributes.get("device_class") or registry.get("device_class") or domain
            if domain == "binary_sensor" and kind == "light":
                kind = "daylight_binary"
            recommended = domain in {"sensor", "binary_sensor", "light", "climate", "cover", "fan", "media_player", "input_boolean", "input_select"} and not registry.get("entity_category")
            items.append({"entity_id": entity_id,
                          "name": registry.get("name") or attributes.get("friendly_name") or entity_id,
                          "state": item["state"].get("state"),
                          "suggested_role": kind, "recommended": recommended,
                          "decision": stored["decisions"].get(entity_id, "unreviewed")})
        present = {item["entity_id"] for item in items}
        return {"zone_id": area_id, "name": definition['name'], "enabled": definition['enabled'], "revision": stored["revision"], "items": items,
                "missing": [{"entity_id": key, "decision": stored['decisions'].get(key, 'unreviewed')} for key in sorted(set(stored['decisions']) | set(definition['extra_entity_ids'])) if key not in present],
                "resolved": not scope.get('missing_area_ids', []) and bool(scope["resolved_area_ids"] or items),
                "applied_to_inference": True}

    def moods(self) -> list[dict[str, Any]]:
        return [dict(item, zone_id=zone['zone_id'], zone_name=zone['name'])
                for zone in self._zone_results for item in zone['moods']]

    def suggestions(self) -> list[dict[str, Any]]:
        return [item.to_dict() for item in self._suggestions]

    async def _derive(self) -> None:
        await self.zones.bootstrap(self.settings.golden_zone_area_ids)
        await self.context.maintain()
        all_definitions = await self.zones.list()
        for zone in all_definitions:
            if not zone['enabled']:
                await self.context.checkpoint(zone['zone_id'], 'paused')
        definitions = [z for z in all_definitions if z['enabled']]
        results, neurons, moods, suggestions = [], {}, [], []
        raw, resolved, missing, requested = {}, set(), set(), set()
        active_ids = []
        # A failed/in-progress derivation cannot attest a fresh learning projection.
        self._learning_projection = None
        learning = {'total': len(all_definitions), 'enabled': len(definitions),
                    'learning_enabled': 0, 'with_source': 0, 'partial_source': 0}
        self._learning_sources = {}
        for zone in definitions:
            scope = await self.world.scope(tuple(zone['area_ids']), tuple(zone['extra_entity_ids']))
            selected = await self.selections.get(zone['zone_id'])
            requested.update(zone['area_ids'])
            resolved.update(scope.get('resolved_area_ids', []))
            missing.update(scope.get('missing_area_ids', []))
            raw.update({item['entity_id']: item for item in scope['entities']})
            entities = [item for item in scope['entities'] if selected['decisions'].get(item['entity_id']) == 'relevant' and item['entity_id'].split('.')[0] in {'sensor', 'binary_sensor', 'input_boolean', 'light', 'switch', 'climate', 'cover', 'fan', 'media_player'}]
            if selected['active']:
                active_ids.append(zone['zone_id'])
            zone_neurons = build_neurons({**scope, 'entities': entities})
            cfg = await self.context.get(zone['zone_id'])
            # A logical HA helper may be explicitly assigned as the zone presence
            # owner. It is never inferred as presence merely because it is boolean.
            zone_neurons = apply_role_overrides(zone_neurons, cfg['roles'])
            summary, climate_neurons = context_summary(zone_neurons, cfg['roles'])
            presence = [n.entity_id for n in zone_neurons if n.entity_id in cfg['roles'].get('presence', []) and n.kind in {'presence', 'occupancy', 'motion'} and n.quality == 'good']
            if cfg['learning']:
                learning['learning_enabled'] += 1
                if presence:
                    learning['with_source'] += 1
                    if len(presence) < len(cfg['roles'].get('presence', [])):
                        learning['partial_source'] += 1
                    self._learning_sources[zone['zone_id']] = presence
            transport_ready = (await self.status())['ready']
            check_state = 'disconnected' if not transport_ready else 'no_source' if not presence else 'partial_source' if len(presence) < len(cfg['roles'].get('presence', [])) else 'ready'
            await self.context.checkpoint(zone['zone_id'], check_state)
            zone_moods = calculate_moods(climate_neurons, connected=self._connected and self._stream_connected, profile=zone['profile'])
            total = sum(summary[k]['total_count'] for k in ('temperature', 'humidity'))
            valid = sum(summary[k]['valid_count'] for k in ('temperature', 'humidity'))
            ambiguous = any(summary[k]['status'] == 'ambiguous' for k in ('temperature', 'humidity'))
            uncertainty = (total-valid)/total if total and not ambiguous else None
            incomplete = any(summary[k]['status'] != 'available' for k in ('temperature', 'humidity'))
            zone_moods = [replace(m,
                score=uncertainty if m.name == 'uncertainty' else None if m.name == 'stable' and incomplete else m.score,
                evidence=({'role_groups': summary, 'aggregation': 'median of valid main sources', 'valid_sources': valid, 'total_sources': total},))
                for m in zone_moods]
            zone_suggestions = build_suggestions(zone_moods, (zone['zone_id'],), zone_name=zone['name'])
            neurons.update({n.entity_id: n for n in zone_neurons})
            moods.extend(zone_moods)
            suggestions.extend(zone_suggestions)
            results.append({'zone_id': zone['zone_id'], 'name': zone['name'], 'profile': zone['profile'],
                            'inventory_count': len(scope['entities']), 'evaluated_count': len(zone_neurons),
                            'counts': {decision: sum(selected['decisions'].get(i['entity_id'], 'unreviewed') == decision for i in scope['entities']) for decision in ('relevant', 'ignored', 'unreviewed')},
                            'summary': summary,
                            'moods': [m.to_dict() for m in zone_moods], 'neurons': [n.to_dict() for n in zone_neurons], 'missing_area_ids': scope.get('missing_area_ids', [])})
        self._scope = {'requested_area_ids': sorted(requested), 'resolved_area_ids': sorted(resolved),
                       'missing_area_ids': sorted(missing), 'entities': list(raw.values())}
        self._zone_results = results
        self._selection_summary = {
            "active_area_ids": active_ids,
            "inventory_count": len(self._scope["entities"]),
            "evaluated_count": len(neurons),
            "excluded_count": len(raw) - len(neurons),
        }
        self._neurons = list(neurons.values())
        self._moods = moods
        self._suggestions = suggestions
        self._learning_projection = learning
        if not self._learning_sources:
            self.attribution.clear()

    async def _on_state_change(self, event_data: dict[str, Any]) -> None:
        pulse_event=False
        async with self._projection_lock:
            accepted = await self.world.update_state(event_data)
            if not accepted:
                return
            now = datetime.now(UTC).timestamp()
            if self._presence_inputs_fresh(now):
                self.brain_live_signals.publish(event_data, now)
                if self.native_capture is not None:
                    self.native_capture.offer(event_data)
                if self.routine_capture is not None:
                    await self.routine_capture.state(event_data, now)
            entity_id = event_data.get("entity_id")
            presence_zones=list(self._presence_runtime_enabled)
            old, new = event_data.get('old_state'), event_data.get('new_state')
            pulse_event=(isinstance(old,dict) and isinstance(new,dict) and
                old.get('state')=='off' and new.get('state')=='on')
            if any(item.entity_id == entity_id for item in self._neurons):
                await self._derive()
                if pulse_event and self._presence_inputs_fresh(datetime.now(UTC).timestamp()):
                    try:
                        stamp = datetime.fromisoformat(new['last_changed'])
                        valid_stamp=stamp.tzinfo is not None
                    except (KeyError, ValueError, TypeError):
                        valid_stamp=False
                    if valid_stamp:
                        occurred = stamp.timestamp();origin = self.attribution.classify_state(new)
                        for zone_id, source in self._learning_sources.items():
                            if entity_id in source:
                                from pilotsuite.core.learning_views import activation_context
                                cfg = await self.context.get(zone_id)
                                result = next((z for z in self._zone_results if z['zone_id'] == zone_id), {})
                                context = activation_context(result.get('summary', {}), cfg['roles']) if cfg['context_learning'] else None
                                if context is not None:
                                    captured = datetime.now(UTC)
                                    # A delayed activation must not inherit a later light/lux
                                    # state. Preserve its valid activity evidence, not false context.
                                    for kind in ('light', 'illuminance'):
                                        group = context[kind]
                                        aligned = (stamp <= captured and
                                            await self.world.context_at_or_before(group['sources'], stamp))
                                        group['timing'] = 'at_or_before_event' if aligned else 'unverified'
                                        if not aligned:
                                            group['value'] = None
                                            group['status'] = 'unknown'
                                    context['captured_at'] = captured.isoformat()
                                await self.context.record(zone_id, entity_id, occurred, origin, context=context)
            await self._shadow_tick_locked(event=event_data)
            await self._zone_presence_tick_locked(event=event_data)
        for zone_id in presence_zones:
            runtime=await self.presence_runtime(zone_id)
            watched=set(runtime.get("raw_sources",[])+([runtime.get("timer")] if runtime.get("timer") else []))
            if entity_id in watched: await self._reconcile_presence_zone(zone_id,"state_change",
                pulse=pulse_event and entity_id in runtime.get("raw_sources",[]))

    async def _on_service_call(self, event: dict[str, Any]) -> None:
        # Context correlation is useful only for zones with explicit active
        # learning consent. No service data or identifiers are persisted.
        now = datetime.now(UTC).timestamp()
        if self.routine_capture is not None and self._presence_inputs_fresh(now):
            await self.routine_capture.service(event,now)
        if not self._learning_sources:
            self.attribution.clear()
            return
        self.attribution.observe_service_event(event)

    async def _on_connection(self, connected: bool) -> None:
        self.brain_live_signals.disconnect()
        if self.native_capture is not None:
            self.native_capture.disconnect()
        self._stream_connected = False
        if self.routine_capture is not None:
            await self.routine_capture.disconnected(datetime.now(UTC).timestamp())
        if not connected:
            self._shadow_views.clear()
            self._shadow_seen.clear()
        if connected:
            # A subscription acknowledgement must not certify the old world.
            await self.refresh(reason="stream_connected", stream_resync=True)
            if self.routine_capture is not None and self._stream_connected:
                async def states():
                    snap = await self.client.snapshot()
                    return {row['entity_id']:row.get('state') for row in snap.get('states', ())}
                await self.routine_capture.connected(states)
            for zone_id in list(self._presence_runtime_enabled): await self._reconcile_presence_zone(zone_id,"stream_reconnect",restart=True)
        else:
            self.attribution.clear()
            async with self._projection_lock:
                await self._derive()
                await self._shadow_tick_locked()

    async def _routine_capture_loop(self) -> None:
        while not self._stop.is_set():
            await asyncio.sleep(2)
            now = datetime.now(UTC).timestamp()
            if self._presence_inputs_fresh(now):
                await self.routine_capture.expire(now)
            elif self.routine_capture.observers:
                await self.routine_capture.disconnected(now)

    async def _refresh_loop(self) -> None:
        while not self._stop.is_set():
            try:
                await asyncio.wait_for(
                    self._stop.wait(),
                    timeout=self.settings.refresh_interval_seconds,
                )
                continue
            except TimeoutError:
                pass
            try:
                await self.refresh(reason="interval")
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                LOGGER.warning("Home Assistant snapshot refresh failed: %s", exc)
                await self.audit.append(
                    "ha.snapshot",
                    outcome="degraded",
                    details={"reason": "interval", "error": type(exc).__name__},
                )

    async def history_view(self, zone_id, payload, *, import_learning=False):
        import time
        from pilotsuite.core.history import interval, normalize, activations, trend_view, retrospective, KINDS
        from pilotsuite.core.context import ROLE_KINDS
        from pilotsuite.core.selections import SelectionConflict
        from pilotsuite.ha.client import HomeAssistantError
        expected = {'start', 'end', 'mode', 'revision'} | ({'consent'} if import_learning else set())
        if not isinstance(payload, dict) or set(payload) != expected:
            raise InvalidSelection('History requires start, end, mode and revision')
        if type(payload['revision']) is not int or payload['mode'] not in ('states','statistics'):
            raise InvalidSelection('Invalid history mode or revision')
        if import_learning and (payload['consent'] is not True or payload['mode'] != 'states'):
            raise InvalidSelection('Explicit historical learning consent and raw states required')
        now = time.time()
        start, end = interval(payload['start'], payload['end'], now)
        if import_learning and (start < now-14*86400-60 or end > now or end-start > 14*86400):
            raise InvalidSelection('Learning import supports at most the last 14 days')
        if self._history_lock.locked():
            raise InvalidSelection('A history request is running; retry after completion')
        async with self._history_lock:
            async with self._projection_lock:
                inventory = await self.selection_inventory(zone_id)
                cfg = await self.context.get(zone_id)
                if inventory['revision'] != payload['revision']:
                    raise SelectionConflict('Zone changed; reload before requesting history')
                candidates = {i['entity_id']:i for i in inventory['items'] if i['decision']=='relevant'}
                roles = {kind:[e for e in cfg['roles'].get(kind,[]) if e in candidates and candidates[e]['suggested_role'] in ROLE_KINDS[kind]] for kind in KINDS}
                if import_learning:
                    if not inventory['enabled'] or not cfg['learning'] or not roles['presence'] or roles['presence'] != cfg['roles'].get('presence'):
                        raise InvalidSelection('Active zone, learning consent and complete relevant presence group required')
                    # Activity-only import. Never infer historical light-context consent.
                    roles = {'presence':roles['presence']}
                if payload['mode']=='statistics':
                    roles = {k:v for k,v in roles.items() if k in ('temperature','humidity','illuminance')}
                ids = sorted({e for group in roles.values() for e in group})
                if not ids:
                    raise InvalidSelection('Save relevant main sensor groups for the requested history type first')
            try:
                raw = await self.client.history(ids,start,end,statistics=payload['mode']=='statistics')
            except (HomeAssistantError, TimeoutError) as exc:
                raise InvalidSelection('HA history unavailable or too large. Try a shorter interval; no partial import was saved.') from exc
            series = normalize(raw['records'],roles,start,end,statistics=payload['mode']=='statistics',metadata=raw['metadata'])
            events = activations(series,roles,start,end) if payload['mode']=='states' else []
            async with self._projection_lock:
                if (await self.selections.get(zone_id))['revision'] != payload['revision']:
                    raise SelectionConflict('Zone changed while history loaded; discard and reload')
                if import_learning:
                    receipt = await self.context.import_history(zone_id,payload['revision'],roles,events,start,end)
                    return {'receipt':receipt,'revision':payload['revision']+1}
                return {'zone_id':zone_id, 'revision':payload['revision'], 'start':start,'end':end,
                        'timezone':cfg['detector'].get('timezone','UTC'),
                        'trends':trend_view(series,roles,start,end,statistics=payload['mode']=='statistics'),
                        'activity':retrospective(events,cfg['detector'],start,end) if payload['mode']=='states' and cfg['learning'] else None,
                        'raw_activation_count':len(events) if cfg['learning'] else None,
                        'selection_basis':'current_saved_main_groups',
                        'excluded_sources':sorted({e for group in cfg['roles'].values() for e in group}-set(ids))}
