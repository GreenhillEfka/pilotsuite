"""Pure evidence qualification; no Recorder reads and no inferred completeness.

Only an independent server-owned coverage producer may construct the typed
attestation (never from browser fields or from the Recorder rows alone).
"""
from dataclasses import dataclass
from datetime import datetime
from .habitus_action_provenance import LightStateEdge
from .habitus_light_evidence_file import AuthorizedLightScope


@dataclass(frozen=True)
class ObservedLightWindow:
    entity: str
    initial: str
    final: str
    transitions: tuple[LightStateEdge, ...]


@dataclass(frozen=True)
class ArrivalBoundary:
    anchor: str
    at: datetime
    before: str
    after: str


@dataclass(frozen=True)
class IndependentCoverage:
    scope: AuthorizedLightScope
    start: datetime
    end: datetime
    windows: tuple[ObservedLightWindow, ...]
    arrival: ArrivalBoundary


def qualified_lights(proof, *, scope, start, end, eligible, edges):
    """Exact bounded coherent windows qualify only under separately attested coverage.

    Compare complete transition chain to the Recorder off→on projection. A
    missing proof/row, uncertainty, stale scope or invalid chronology cannot
    become a no-action counterexample or a recommendation training example.
    """
    if (type(proof) is not IndependentCoverage or proof.scope != scope or proof.start != start
            or proof.end != end or type(proof.windows) is not tuple or len(proof.windows)>128
            or type(proof.arrival) is not ArrivalBoundary or proof.arrival.anchor != scope.anchor
            or proof.arrival.at != start or (proof.arrival.before,proof.arrival.after)!=('off','on')):
        return frozenset()
    covered=set();seen=set();count=0
    try:
        for window in proof.windows:
            if (type(window) is not ObservedLightWindow or window.entity in seen or window.entity not in eligible
                    or type(window.transitions) is not tuple):
                return frozenset()
            seen.add(window.entity);count+=len(window.transitions)
            if count>4096:return frozenset()
            # A lamp already on at arrival did not present a comparable opportunity.
            if window.initial!='off' or window.final not in ('off','on'):continue
            prior=window.initial;previous=start;ons=[];valid=True
            for edge in window.transitions:
                if (type(edge) is not LightStateEdge or edge.entity!=window.entity or edge.at.utcoffset() is None
                        or not previous<edge.at<end or edge.before!=prior or edge.after not in ('on','off')
                        or edge.before==edge.after or edge.restored is not False or edge.assumed is not False):
                    valid=False;break
                prior=edge.after;previous=edge.at
                if edge.after=='on':ons.append((edge.at,edge.before,edge.after))
            actual=[(edge.at,edge.before,edge.after) for edge in edges if edge.entity==window.entity
                    and not edge.restored and not edge.assumed and start<edge.at<end]
            # No invalid or additional edge may be erased by the comparison.
            if (valid and prior==window.final and len(actual)==sum(edge.entity==window.entity for edge in edges)
                    and tuple(ons)==tuple(actual)):
                covered.add(window.entity)
    except (ValueError,TypeError,AttributeError):
        return frozenset()
    return frozenset(covered)
