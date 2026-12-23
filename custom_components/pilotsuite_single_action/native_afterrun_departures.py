"""Private finite read-only departure accounting producer.

Not registered as an HA service nor connected to grading or helper writes.
A future caller must provide current server-owned enrollment, proof resolution
and authorization lease. No household data is persisted by this producer.
"""
from asyncio import timeout, shield, current_task
from contextlib import suppress
from dataclasses import dataclass
from datetime import datetime, timezone
from time import monotonic

from .afterrun_core_source import native_observer_source
from .afterrun_departure_ledger import DepartureLedger, exact_recorder_contexts
from .afterrun_observer_lifecycle import ObserverLifecycle, MAX_WINDOW_SECONDS
from .afterrun_paired_horizon import fixed_horizon_plan, common_horizon_accounting


@dataclass(frozen=True, slots=True)
class DepartureObservation:
    finish: object
    cancel: object
    is_current: object


async def start_departure_observation(hass, enrolled, proof, baseline, variant, *,
                                     explicit, authorized, resolve_enrolled, resolve_proof, fixed=False):
    """Observe exact enrolled scope until finish/cancel, or fail closed.

    The lease is synchronous and must bind the active actor, session, scope,
    permission and enrollment. Resolver callbacks re-prove exact enrollment
    and loaded rule. Only aggregate accounting exits on successful sealing.
    """
    from homeassistant.const import EVENT_CALL_SERVICE, EVENT_STATE_CHANGED, __version__
    from homeassistant.core import callback
    from homeassistant.components.recorder import get_instance, history
    from homeassistant.components.recorder.db_schema import RecorderRuns
    from homeassistant.helpers.recorder import session_scope
    from homeassistant.components.trace.util import async_get_trace
    from sqlalchemy import select

    if explicit is not True or __version__ not in ("2026.12.2", "2026.12.3"):
        return None
    plan=fixed_horizon_plan(proof) if fixed is True else None
    if type(fixed) is not bool or fixed and (plan is None or variant not in plan.variants):
        return None
    try:
        ledger = DepartureLedger(enrolled, proof, baseline, variant,window_seconds=plan.seconds if plan else None)
        recorder = get_instance(hass)
    except (ValueError, KeyError, TypeError, RuntimeError, AttributeError):
        return None
    keys = frozenset(ledger.allowed)
    lifecycle = ObserverLifecycle()
    closed = finishing = disposed = False
    heartbeat = recorder_remove = seal_timer = seal_task = None
    sealed_result=None
    result_expires=None
    boundary = None

    def clock():
        return datetime.now(timezone.utc).timestamp(), monotonic()

    def current():
        try:
            return (not closed and authorized(enrolled) is True and get_instance(hass) is recorder
                    and recorder.is_running is True and recorder.enabled is True and recorder.recording is True
                    and EVENT_STATE_CHANGED not in recorder.exclude_event_types
                    and recorder.async_get_queued_states(keys) is None
                    and (recorder.entity_filter is None or all(recorder.entity_filter(key) for key in keys)))
        except Exception:
            return False

    @callback
    def close_resources():
        nonlocal closed, heartbeat, recorder_remove
        if closed:
            return
        closed = True
        if heartbeat is not None:
            heartbeat.cancel()
            heartbeat = None
        if recorder_remove is not None:
            with suppress(Exception):
                recorder_remove()
            recorder_remove = None
        lifecycle.close()
        if not ledger.sealed:
            ledger.invalidate()
        ledger.initial.clear()
        ledger.states.clear()
        ledger.edges.clear()
        ledger.cases.clear()
        ledger.pending = ledger.owned = None

    @callback
    def cancel(*_):
        nonlocal disposed,sealed_result,seal_timer,seal_task
        disposed=True;sealed_result=None
        if seal_timer is not None:seal_timer.cancel();seal_timer=None
        if seal_task is not None and seal_task is not current_task():seal_task.cancel()
        close_resources()

    @callback
    def tick():
        nonlocal heartbeat
        if not current() or boundary is None:
            cancel()
            return
        wall, mono = clock()
        if not lifecycle.heartbeat(binding=enrolled.binding, wall=wall, mono=mono):
            cancel()
            return
        heartbeat = hass.loop.call_later(2, tick)

    async def exact_enrollment():
        if not current():
            return None
        try:
            actual = await resolve_enrolled()
            exact_proof = await resolve_proof()
            return actual if current() and actual == enrolled and exact_proof == ledger.proof else None
        except Exception:
            return None

    subscribe, snapshot = native_observer_source(hass, enrolled, expected_start_context=ledger.expected_start_context)
    initial = None

    async def capture(watched):
        nonlocal initial
        if not current():
            return {}
        initial = await snapshot(watched)
        return initial

    def consume(event, active_boundary):
        if not current() or not ledger.consume(event, active_boundary):
            cancel()
            return False
        return True

    @callback
    def recorder_control(data):
        return data.get("domain") == "recorder"

    if not current():
        return None
    try:
        recorder_remove = hass.bus.async_listen(EVENT_CALL_SERVICE, cancel, event_filter=recorder_control)
        boundary = await lifecycle.open(enrolled, explicit=True, subscribe=subscribe, resolve=exact_enrollment,
                                        snapshot=capture, clock=clock, consume=consume)
        if not boundary or not current() or not ledger.begin(boundary, initial):
            cancel()
            return None
        initial = None
        tick()
    except Exception:
        cancel()
        return None
    except BaseException:
        cancel()
        raise

    async def trace(item, run):
        return await async_get_trace(hass, item, run)

    async def finalize():
        nonlocal finishing
        if finishing or not current() or lifecycle._boundary is not boundary:
            cancel()
            return None
        finishing = True
        # The server callback fixes the end before trace/Recorder awaits.
        # Post-window events conservatively invalidate the common cohort.
        fixed_end=datetime.now(timezone.utc) if plan is not None else None
        try:
            if fixed_end is not None and not ledger.planned_end<=fixed_end.timestamp()<=ledger.planned_end+5:
                return None
            if not await lifecycle.confirm(exact_enrollment):
                return None
            if not await ledger.verify_traces(is_current=lambda: current() and lifecycle._boundary is boundary,
                                              resolve=resolve_proof, read_trace=trace):
                return None
            final = await snapshot(keys)
            end = fixed_end if fixed_end is not None else datetime.now(timezone.utc)
            if not boundary.starts_wall < end.timestamp() < boundary.starts_wall + MAX_WINDOW_SECONDS:
                return None
            # Immutable copies of bounded points for the Recorder worker. Any
            # subsequent observed change fails the final chain/digest check.
            seed = dict(ledger.initial)
            edges = {key: tuple(value) for key, value in ledger.edges.items()}
            start = datetime.fromtimestamp(boundary.starts_wall, timezone.utc)

            def read_contexts():
                with session_scope(hass=hass, read_only=True) as session:
                    runs = session.execute(select(RecorderRuns.start, RecorderRuns.end, RecorderRuns.closed_incorrect)
                        .order_by(RecorderRuns.start.desc(), RecorderRuns.run_id.desc()).limit(2)).all()
                    if not runs or runs[0].end is not None or runs[0].closed_incorrect is not False:
                        return None
                    if len(runs) == 2 and (runs[1].end is None or runs[1].end > runs[0].start):
                        return None
                    began = runs[0].start
                    if began.utcoffset() is None:
                        began = began.replace(tzinfo=timezone.utc)
                    if began > start:
                        return None
                    return exact_recorder_contexts(session, boundary=boundary, end=end.timestamp(), initial=seed, edges=edges)

            async with timeout(8):
                if pending := recorder.async_get_commit_future():
                    await shield(pending)
                if not current():
                    return None
                contexts = await recorder.async_add_executor_job(read_contexts)
                if contexts is None or not current():
                    return None
                rows = await recorder.async_add_executor_job(history.get_significant_states, hass, start, end,
                                                              sorted(keys), None, True, False, False, False, False)
            if not await lifecycle.confirm(exact_enrollment) or final != await snapshot(keys) or not current():
                return None
            result = ledger.reconcile(boundary=boundary, end=end.timestamp(), final=final, rows=rows,
                                      current=True, context_proof=contexts)
            if not result["recorder_reconciled"]:return None
            if plan is not None:
                result['common_horizons']=common_horizon_accounting(ledger,plan)
            return result
        except Exception:
            return None
        finally:
            close_resources()

    def sealed_authorized():
        try:
            return not disposed and sealed_result is not None and monotonic()<result_expires and authorized(enrolled) is True
        except Exception:return False

    async def seal():
        nonlocal sealed_result,result_expires
        result=await finalize()
        if result is not None and not disposed:
            sealed_result=result;result_expires=monotonic()+120
            if not sealed_authorized():cancel()

    if plan is not None:
        @callback
        def start_seal():
            nonlocal seal_task,seal_timer
            seal_timer=None
            if not disposed:seal_task=hass.async_create_task(seal())
        seal_timer=hass.loop.call_later(max(0,boundary.starts_mono+plan.seconds+.05-monotonic()),start_seal)

    async def finish():
        if plan is None:return await finalize()
        # A client cannot select the endpoint by finishing early. Only the
        # already sealed aggregate can leave this server-owned window.
        if not sealed_authorized():return None
        try:
            actual=await resolve_enrolled();exact_proof=await resolve_proof()
            return sealed_result if sealed_authorized() and actual==enrolled and exact_proof==ledger.proof else None
        except Exception:return None
        finally:cancel()

    return DepartureObservation(finish,cancel,lambda: (current() and lifecycle._boundary is boundary) or sealed_authorized())
