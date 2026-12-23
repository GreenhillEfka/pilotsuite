"""Read-only aggregate replay for one exact authorized native editor binding."""
from collections.abc import Mapping
from copy import deepcopy
from math import isfinite
import re

from .afterrun_evidence import normalize
from .afterrun_replay import replay


async def read_afterrun_review(request, *, resolve, read_cases, read_observed=None, include_quality=False, attest_quality=None, attest_cohort=None, quality_teststand=False):
    """Trust only server-bound callbacks, not browser-supplied evidence."""
    if not isinstance(request, Mapping) or set(request) != {"anchor","rule","helper","path","candidate"}:
        return None
    ids = tuple(request[key] for key in ("anchor","rule","helper"))
    for entity, domain in zip(ids, ("binary_sensor","automation","input_number"), strict=True):
        if not isinstance(entity, str) or not re.fullmatch(domain+r"\.[a-z0-9_]{1,128}", entity):
            return None
    path, candidate = request["path"], request["candidate"]
    if path not in ("action/0/choose/0/sequence/0","action/1/then/0") or type(candidate) is not int:
        return None
    binding_request = (*ids, path)
    proof = await resolve(*binding_request)
    if not isinstance(proof, Mapping):
        return None
    proof = deepcopy(dict(proof))
    binding, baseline, grid = (proof.get(k) for k in ("binding","baseline","grid"))
    if (type(binding) is not tuple or len(binding) != 5
            or (binding[0],binding[1],binding[3]) != ids
            or not isinstance(binding[2],str) or not binding[2]
            or not isinstance(binding[4],str) or not re.fullmatch(r"timer\.[a-z0-9_]{1,128}",binding[4])
            or not isinstance(proof.get("config"),Mapping) or not proof["config"]
            or not isinstance(proof.get("native_rule_id"),str)
            or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}",proof["native_rule_id"])
            or type(grid) is not tuple or len(grid)!=3 or any(type(n) is not int for n in grid)
            or proof.get("path") != path):
        return None
    lo, hi, step = grid
    if step <= 0 or any(type(n) is not int or not max(5,lo) <= n <= min(30,hi) or (n-lo)%step for n in (baseline,candidate)):
        return None
    try:
        cases = await read_cases(deepcopy(proof))
    except (TimeoutError, KeyError):
        cases = None
    observed=None
    if read_observed is not None:
        if await resolve(*binding_request) != proof:return None
        # The same exact selected rule/anchor/helper revision and admin session
        # bound the observed-only read. This is intentionally separate from
        # attested native timer evidence and never enters replay scoring.
        try:
            from .afterrun_return_gaps import recorded_return_gaps
            import asyncio
            async with asyncio.timeout(10):
                history,start,end=await read_observed(deepcopy(proof))
            observed=recorded_return_gaps(ids[0],history,start,end,baseline=baseline,grid=grid,candidate=candidate)
        except Exception:
            observed=None
    if await resolve(*binding_request) != proof:
        return None
    aggregate = dict(counts={},eligible=0,sufficient_coverage=False)
    from .afterrun_quality import unavailable,qualify,QUALITY_EVIDENCE_READY
    qualified_source=include_quality and callable(attest_quality) and (QUALITY_EVIDENCE_READY is True or quality_teststand is True)
    quality=unavailable()
    evidence=[]
    if isinstance(cases,(list,tuple)) and len(cases)<=256:
        keys=("anchor_rows","timer_rows","coverage","nominal_at","guard_clear","completion_at","trace_checked")
        rows=[]
        for case in cases:
            if not isinstance(case,Mapping) or any(k not in case for k in keys):
                if qualified_source:evidence.append(({},None))
                continue
            bounds=case["coverage"]
            if (not isinstance(bounds,(list,tuple)) or len(bounds)!=2 or
                any(type(v) not in (int,float) or abs(v)>1e15 or not isfinite(v) for v in bounds) or
                not callable(case["nominal_at"]) or not callable(case["guard_clear"]) or
                any(not isinstance(case[k],(list,tuple)) or len(case[k])>512 for k in ("anchor_rows","timer_rows"))):
                if qualified_source:evidence.append(({},None))
                continue
            try:
                episode=normalize(case.get("raw"),binding=binding,baseline=baseline,config=proof["config"],
                    native_rule_id=proof["native_rule_id"],**{k:case[k] for k in keys})
            except (TypeError, ValueError, KeyError):
                if qualified_source:evidence.append(({},None))
                continue
            if episode is not None:
                rows.append(episode)
                if qualified_source:
                    # Only an injected trusted finite observer can supply
                    # the independently reconciled attestation. The native
                    # product does not currently register such a producer.
                    try:attestation=attest_quality(deepcopy(proof),case,deepcopy(episode))
                    except Exception:attestation=None
                    evidence.append((episode,attestation))
            elif qualified_source:evidence.append(({},None))
        rows.sort(key=lambda row:(row["start"],row["id"]))
        report=replay(rows,binding=binding,baseline=baseline,candidate=candidate)
        aggregate={k:report[k] for k in ("counts","eligible","sufficient_coverage")}
        if qualified_source:
            evidence.sort(key=lambda pair:(pair[0].get('start',float('inf')),pair[0].get('id','')))
            try:cohort=attest_cohort(deepcopy(proof),candidate,tuple(cases)) if callable(attest_cohort) else None
            except Exception:cohort=None
            quality=qualify(evidence,binding=binding,baseline=baseline,candidate=candidate,cohort=cohort)
    return dict(anchor=ids[0],rule=ids[1],helper=ids[2],path=path,baseline=baseline,
                candidate=candidate,replay=aggregate,
                **({"observed_return_gaps":observed} if read_observed is not None else {}),
                **({"quality":quality} if include_quality else {}))


async def bind_afterrun_session(connection, *, principal, resolve_current):
    """Pin one authenticated native editor session before reading history.

    The caller supplies an admin-only principal and trusted current native
    parameter resolver; never attach a browser-supplied resolver.
    """
    refresh = getattr(connection, "refresh_token_id", None)
    owner = await principal(connection)
    owner_id = getattr(owner, "id", None)
    if not refresh or not owner_id or not getattr(owner, "is_admin", False):
        return None

    async def resolve(anchor, rule, helper, path):
        actor = await principal(connection)
        if (getattr(connection, "refresh_token_id", None) != refresh
                or getattr(actor, "id", None) != owner_id
                or not getattr(actor, "is_admin", False)):
            return None
        return resolve_current(actor, anchor, rule, helper, path)

    return resolve


async def read_observed_native_review(hass,request,*,resolve,include_quality=False):
    """Shared native two-hour observed-only read; never supply replay evidence."""
    async def unobserved(_proof):
        return None  # No independently attested native timer episodes.
    async def observed_presence(proof):
        from .zone_recorder_window import read_significant_zone_window
        return await read_significant_zone_window(hass,{proof['binding'][0]},hours=2)
    return await read_afterrun_review(request,resolve=resolve,read_cases=unobserved,read_observed=observed_presence,include_quality=include_quality)
