"""One isolated DEC-05 create-only path; no live HA client or generic commands."""
from __future__ import annotations

import asyncio
from dataclasses import asdict, dataclass, field
from hmac import compare_digest
import re
from secrets import token_hex
from time import time
from typing import Protocol

from aiohttp import web

from .core.organization import fingerprint
from .core.organization_store import LAB_APPROVAL_CHANGED_BEFORE_SEND, NATIVE_LAB_KIND
from .core.selections import InvalidSelection, SelectionConflict
from .ha.client import HomeAssistantError
from .organization_service import validate_payload

ZONE = 'native-lab'
OBJECT = 'pilotsuite_native_lab_inert'
ENTITY = f'automation.{OBJECT}'
SOURCE = 'binary_sensor.pilotsuite_native_lab_input'
SOURCE_IDENTITY = 'native-lab-input-v1'
ACTOR = 'synthetic-lab-operator'
NO_STORE = {'Cache-Control': 'no-store'}


def _session_denied() -> web.HTTPForbidden:
    return web.HTTPForbidden(text='Aktuelle Labor-Schreibsitzung erforderlich; Vorschau neu erstellen',
                             headers=NO_STORE)


@dataclass(frozen=True, slots=True)
class _LabGrant:
    session_id: str
    approval_id: str
    proof: str = field(repr=False)


class NativeLabAuthority:
    """One active synthetic writer, controlled only by the in-process lab harness.

    Use on the serving event loop. A new authority starts denied. A credential
    is never reused, including across session changes for the same operator.
    """

    def __init__(self):
        self._grant: _LabGrant | None = None

    def _issue(self, session_id: str) -> str:
        self._grant = _LabGrant(session_id, token_hex(16), token_hex(32))
        return self._grant.proof

    def begin_session(self) -> str:
        return self._issue(token_hex(16))

    def rotate_proof(self) -> str:
        if self._grant is None:
            raise ValueError('No active synthetic write session')
        return self._issue(self._grant.session_id)

    def revoke(self) -> None:
        self._grant = None

    def authenticate(self, auth: list[str]) -> _LabGrant:
        current = self._grant
        if (current is None or len(auth) != 1 or not auth[0].isascii()
                or not compare_digest(auth[0], 'Bearer ' + current.proof)):
            raise _session_denied()
        return current

    def is_current(self, grant: _LabGrant) -> bool:
        return self._grant is grant

    def require_current(self, grant: _LabGrant) -> None:
        if not self.is_current(grant):
            raise _session_denied()


def definition() -> dict:
    return {
        'id': OBJECT, 'alias': 'PilotSuite Native Lab Inert', 'initial_state': False, 'mode': 'single',
        'triggers': [{'trigger': 'state', 'entity_id': SOURCE, 'to': 'on'}],
        'conditions': [], 'actions': [],
    }


@dataclass(frozen=True, slots=True)
class LabBasis:
    instance_id: str
    source_entity: str
    source_identity: str
    binding_revision: int
    policy_revision: int
    permitted: bool
    stopped: bool
    vacant: bool


@dataclass(frozen=True, slots=True)
class LabCreate:
    basis: LabBasis
    attempt_id: str
    expires_at: float

    @staticmethod
    def definition() -> dict:
        return definition()


@dataclass(frozen=True, slots=True)
class LabDefinition:
    attempt_id: str
    object_id: str
    instance_id: str
    definition: dict


@dataclass(frozen=True, slots=True)
class LabRuntime:
    attempt_id: str
    object_id: str
    entity_id: str
    instance_id: str
    state: str


class CreateRejected(Exception):
    """Authoritative adapter rejection before mutation (not a network failure)."""


class NativeLabAdapter(Protocol):
    """Trusted test adapter only, injected in-process. There is no HA implementation.

    create_disabled must atomically enforce the exact instance, current grant,
    stop, binding and policy revision, expiry, and vacancy of the key/entity/name through
    insert, with disabled state from first visibility. No upsert, retry, or
    post-insert deactivation. Policy revision increases on grant/stop changes,
    including re-enabling. Reads independently report persisted provenance.
    """

    @property
    def instance_id(self) -> str: ...

    async def inspect(self) -> LabBasis: ...
    async def create_disabled(self, command: LabCreate) -> None: ...
    async def read_definition(self) -> LabDefinition | None: ...
    async def read_runtime(self) -> LabRuntime | None: ...


class NativeLabWrite:
    def __init__(self, service, adapter: NativeLabAdapter, authority: NativeLabAuthority):
        self.service = service
        self.adapter = adapter
        self.authority = authority
        self.instance_id = adapter.instance_id
        if not isinstance(self.instance_id, str) or not re.fullmatch(r'[0-9a-f]{32}', self.instance_id):
            raise ValueError('Expected a synthetic fixture instance ID')

    async def _basis(self) -> LabBasis:
        async with asyncio.timeout(5):
            basis = await self.adapter.inspect()
        if not isinstance(basis, LabBasis) or basis.instance_id != self.instance_id:
            raise SelectionConflict('Laborinstanz nicht bestätigt')
        if basis.permitted is not True or basis.stopped is not False:
            raise web.HTTPForbidden(text='Laborfreigabe fehlt oder Stop ist wirksam', headers=NO_STORE)
        if (basis.source_entity != SOURCE or basis.source_identity != SOURCE_IDENTITY
                or any(type(rev) is not int or rev < 1 for rev in (basis.binding_revision, basis.policy_revision))):
            raise SelectionConflict('Statische Laborbindung nicht bestätigt')
        if basis.vacant is not True:
            raise SelectionConflict('Laborobjekt oder Name bereits belegt; kein Upsert')
        return basis

    @staticmethod
    def _operation() -> dict:
        return {'object_id': OBJECT, 'entity_id': ENTITY, 'definition': definition(),
                'effect': 'create_disabled_only', 'before': 'absent', 'desired_state': 'off'}

    async def _zone_revision(self, revision):
        zone = next((zone for zone in await self.service.zones.list() if zone['zone_id'] == ZONE), None)
        if not zone or not zone['enabled'] or zone['revision'] != revision:
            raise SelectionConflict('Laborzone fehlt, ist inaktiv oder hat eine andere Revision')

    async def preview(self, grant: _LabGrant, payload):
        validate_payload(payload, ('revision',))
        async with self.service._projection_lock:
            await self._zone_revision(payload['revision'])
            self.authority.require_current(grant)
            basis = await self._basis()
            self.authority.require_current(grant)
            return await self.service.plans.organization_plan_create(
                ZONE, payload['revision'], [self._operation()], kind=NATIVE_LAB_KIND,
                details={'basis': asdict(basis), 'actor': ACTOR, 'approval_id': grant.approval_id,
                         'scope': 'isolated_loopback_double',
                         'rollback': 'blocked', 'activation': 'blocked', 'execution': 'blocked',
                         'existing_object_changes': 'blocked', 'physical_effect': 'not_evaluated'})

    async def decide(self, grant: _LabGrant, plan_id, payload, *, discard):
        validate_payload(payload, ('sha256',) if discard else ('sha256', 'confirm'))
        digest = payload['sha256']
        if not isinstance(digest, str) or not re.fullmatch(r'[0-9a-f]{64}', digest):
            raise InvalidSelection('Genauer Vorschau-Digest erforderlich')
        if not discard and payload['confirm'] is not True:
            raise InvalidSelection('Ausdrückliche Bestätigung erforderlich')
        plans = self.service.plans
        async with self.service._projection_lock:
            plan = await plans.organization_plan_get(ZONE, plan_id)
            self.authority.require_current(grant)
            if (plan['kind'] != NATIVE_LAB_KIND or plan['details']['actor'] != ACTOR
                    or plan['details']['basis']['instance_id'] != self.instance_id):
                raise InvalidSelection('Kein Ticket für diese Laborsitzung und Instanz')
            if plan['details'].get('approval_id') != grant.approval_id:
                raise _session_denied()
            if plan['sha256'] != digest:
                raise SelectionConflict('Plan-Prüfsumme stimmt nicht')
            if discard or plan['state'] != 'preview':
                plan, changed = await plans.organization_lab_consume(
                    ZONE, plan_id, digest, ACTOR, self.instance_id, grant.approval_id, discard=discard)
                self.authority.require_current(grant)
                if not discard and plan['operations'][0].get('outcome') in ('sending', 'unknown'):
                    plan = await self._readback(plan)
                return {**plan, 'replayed': not changed, 'write_attempted': False}
            if time() >= plan['expires_at']:
                raise SelectionConflict('Vorschau abgelaufen; neu prüfen')
            if (fingerprint({k: v for k, v in plan.items() if k != 'sha256'}) != digest
                    or plan['operations'] != [self._operation()]):
                raise SelectionConflict('Gespeicherte Vorschau entspricht nicht dem bestätigten Auftrag')
            await self._zone_revision(plan['revision'])
            self.authority.require_current(grant)
            basis = await self._basis()
            self.authority.require_current(grant)
            if asdict(basis) != plan['details']['basis']:
                raise SelectionConflict('Laborbindung seit der Vorschau geändert')
            plan, claimed = await plans.organization_lab_consume(
                ZONE, plan_id, digest, ACTOR, self.instance_id, grant.approval_id)
            if not self.authority.is_current(grant):
                if claimed:
                    # Only this caller owned the claim. Nothing reached the adapter;
                    # record that fact before allowing a fresh ticket on this fixture.
                    await plans.organization_progress(ZONE, plan_id, 0, 'conflict',
                                                       lab_receipt={'reason': LAB_APPROVAL_CHANGED_BEFORE_SEND})
                raise _session_denied()
            if not claimed:
                return {**plan, 'replayed': True, 'write_attempted': False}

            # Claim, expiry/revision check, and sending marker were one SQLite commit.
            # A crash or cancellation leaves a durable, read-only recovery path.
            if time() >= plan['expires_at']:
                plan = await plans.organization_progress(ZONE, plan_id, 0, 'conflict',
                                                         lab_receipt={'reason': 'expired_before_send'})
                return {**plan, 'replayed': False, 'write_attempted': False}
            command = LabCreate(basis, plan_id, plan['expires_at'])
            confirmed = False
            try:
                async with asyncio.timeout(5):
                    await self.adapter.create_disabled(command)
                confirmed = True
            except CreateRejected:
                plan = await plans.organization_progress(ZONE, plan_id, 0, 'conflict', False,
                                                         lab_receipt={'reason': 'atomic_create_rejected'})
                return {**plan, 'replayed': False, 'write_attempted': True}
            except (HomeAssistantError, TimeoutError):
                pass  # Never infer absence or retry: first compare independent reads.
            plan = await self._readback(plan, confirmed)
            return {**plan, 'replayed': False, 'write_attempted': True}

    async def _readback(self, plan, confirmed=None):
        plans = self.service.plans
        try:
            async with asyncio.timeout(5):
                saved, runtime = await asyncio.gather(self.adapter.read_definition(), self.adapter.read_runtime(),
                                                      return_exceptions=True)
        except TimeoutError:
            saved = runtime = None
        identity = plan['id'], OBJECT, self.instance_id
        expected_definition = LabDefinition(*identity, definition())
        expected_runtime = LabRuntime(plan['id'], OBJECT, ENTITY, self.instance_id, 'off')
        definition_matches = (isinstance(saved, LabDefinition)
                              and fingerprint(asdict(saved)) == fingerprint(asdict(expected_definition)))
        runtime_matches = runtime == expected_runtime
        if definition_matches and runtime_matches:
            receipt = {'definition': asdict(expected_definition), 'runtime': asdict(expected_runtime)}
            outcome = 'verified'
        else:
            mismatch = ((isinstance(saved, LabDefinition) and not definition_matches)
                        or (isinstance(runtime, LabRuntime) and not runtime_matches))
            receipt = {'reason': 'readback_mismatch' if mismatch else 'readback_incomplete',
                       'definition_matches': definition_matches, 'runtime_matches': runtime_matches}
            outcome = 'conflict' if mismatch else 'unknown'
        return await plans.organization_progress(ZONE, plan['id'], 0, outcome, confirmed, lab_receipt=receipt)


def register_native_lab(app, service, adapter: NativeLabAdapter, authority: NativeLabAuthority) -> None:
    lab = NativeLabWrite(service, adapter, authority)

    async def endpoint(request):
        sockname = request.transport.get_extra_info('sockname') if request.transport else None
        if (request.remote != '127.0.0.1' or not sockname or sockname[0] != '127.0.0.1'
                or request.host != f'127.0.0.1:{sockname[1]}'
                or request.headers.get('X-PilotSuite-Native-Lab') != '1'
                or request.headers.get('Sec-Fetch-Site') not in (None, 'same-origin')
                or request.headers.get('Origin') not in (None, f'http://{request.host}')):
            raise web.HTTPForbidden(text='Authentifizierte Laborsitzung erforderlich', headers=NO_STORE)
        grant = authority.authenticate(request.headers.getall('Authorization', []))
        if request.match_info['zone_id'] != ZONE:
            raise web.HTTPNotFound(headers=NO_STORE)
        if request.content_type != 'application/json':
            raise web.HTTPUnsupportedMediaType(headers=NO_STORE)
        try:
            payload = await request.json()
        except (ValueError, RecursionError) as exc:
            raise InvalidSelection('Ungültiges JSON') from exc
        plan_id = request.match_info.get('plan_id')
        try:
            result = (await lab.preview(grant, payload) if plan_id is None else
                      await lab.decide(grant, plan_id, payload, discard=request.match_info['decision'] == 'discard'))
            authority.require_current(grant)
        except (HomeAssistantError, TimeoutError):
            return web.json_response({'error': 'native_lab_unavailable'}, status=503, headers=NO_STORE)
        details = {key: value for key, value in result['details'].items() if key != 'approval_id'}
        return web.json_response({**result, 'details': details}, headers=NO_STORE)

    app.router.add_post('/api/v1/zones/{zone_id}/native-lab-automation/preview', endpoint)
    app.router.add_post('/api/v1/zones/{zone_id}/native-lab-automation/{plan_id}/{decision:confirm|discard}', endpoint)
