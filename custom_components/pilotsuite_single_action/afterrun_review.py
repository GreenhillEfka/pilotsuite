"""Read-only aggregate replay for one exact authorized native editor binding."""
from collections.abc import Mapping
from copy import deepcopy
from math import isfinite
import re

from .afterrun_evidence import normalize
from .afterrun_replay import replay


async def read_afterrun_review(request, *, resolve, read_cases):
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
    if await resolve(*binding_request) != proof:
        return None
    aggregate = dict(counts={},eligible=0,sufficient_coverage=False)
    if isinstance(cases,(list,tuple)) and len(cases)<=256:
        keys=("anchor_rows","timer_rows","coverage","nominal_at","guard_clear","completion_at","trace_checked")
        rows=[]
        for case in cases:
            if not isinstance(case,Mapping) or any(k not in case for k in keys):
                continue
            bounds=case["coverage"]
            if (not isinstance(bounds,(list,tuple)) or len(bounds)!=2 or
                any(type(v) not in (int,float) or abs(v)>1e15 or not isfinite(v) for v in bounds) or
                not callable(case["nominal_at"]) or not callable(case["guard_clear"]) or
                any(not isinstance(case[k],(list,tuple)) or len(case[k])>512 for k in ("anchor_rows","timer_rows"))):
                continue
            try:
                episode=normalize(case.get("raw"),binding=binding,baseline=baseline,config=proof["config"],
                    native_rule_id=proof["native_rule_id"],**{k:case[k] for k in keys})
            except (TypeError, ValueError, KeyError):
                continue
            if episode is not None:
                rows.append(episode)
        rows.sort(key=lambda row:(row["start"],row["id"]))
        report=replay(rows,binding=binding,baseline=baseline,candidate=candidate)
        aggregate={k:report[k] for k in ("counts","eligible","sufficient_coverage")}
    return dict(anchor=ids[0],rule=ids[1],helper=ids[2],path=path,baseline=baseline,
                candidate=candidate,replay=aggregate)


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
