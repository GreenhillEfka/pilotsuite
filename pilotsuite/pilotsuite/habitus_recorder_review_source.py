"""Bind qualified local Recorder observations to the report's typed reader."""
from dataclasses import dataclass
from datetime import datetime
import re

from .habitus_action_provenance import ActionWitness, LightStateEdge, normalize_light_actions
from .habitus_light_evidence_file import AuthorizedLightScope
from .habitus_light_review import LightOpportunity
from .habitus_light_review_api import ScopedLightEvidence
from .habitus_coverage import IndependentCoverage, qualified_lights

_LIGHT = re.compile(r'light\.[a-z0-9_]{1,128}\Z')


@dataclass(frozen=True)
class ScopedRecorderWindow:
    """One authorized same-revision observation; independent coverage is optional."""
    start: datetime
    end: datetime
    eligible_lights: frozenset[str]
    recorder_report: dict
    witnesses: tuple = ()
    coverage: IndependentCoverage | None = None


@dataclass(frozen=True)
class BoundRecorderReport:
    scope: AuthorizedLightScope
    zone_lights: frozenset[str]
    rule_targets: frozenset[str]
    group_members: dict
    windows: tuple[ScopedRecorderWindow, ...]


def bind_recorder_review_source(load_report):
    """Adapt an authorized server loader; never fetch by raw request parameters."""
    async def read(scope):
        if not isinstance(scope, AuthorizedLightScope):
            return None
        report = await load_report(scope)
        if not isinstance(report, BoundRecorderReport) or report.scope != scope:
            return None
        try:
            if len(report.windows) > 256 or len(report.zone_lights) > 128 or any(
                not isinstance(light, str) or not _LIGHT.fullmatch(light) for light in report.zone_lights
            ):
                return None
            episodes, previous_end = [], None
            for window in sorted(report.windows, key=lambda row: row.start):
                if (window.start.utcoffset() is None or window.end.utcoffset() is None
                    or window.end <= window.start or (previous_end is not None and window.start < previous_end)
                    or not window.eligible_lights <= report.zone_lights):
                    return None
                previous_end = window.end
                observed = window.recorder_report
                if set(observed) != {'edges','incomplete_entities'}:
                    return None
                raw = observed['edges']
                gaps = frozenset(observed['incomplete_entities'])
                if (len(raw) > 4096 or not gaps <= report.zone_lights
                    or any(row['entity'] not in report.zone_lights for row in raw)):
                    return None
                comparable = window.eligible_lights - gaps
                edges = [LightStateEdge(datetime.fromisoformat(row['at']), row['entity'],
                           row['before'], row['after'], row.get('context_id'),
                           row.get('restored',False) is not False,
                           row.get('assumed',False) is not False) for row in raw]
                # `window` is supplied by the authorized server-side reader only.
                # A wire-shaped witness is not accepted from browser input.
                if len(window.witnesses)>4096:
                    return None
                witnesses=[]
                for item in window.witnesses:
                    if isinstance(item,ActionWitness):
                        witnesses.append(item)
                    elif type(item) is dict and set(item)=={'at','entity','context_id','origin'} and item['origin']=='manual':
                        witnesses.append(ActionWitness(datetime.fromisoformat(item['at']),item['entity'],
                                                       item['context_id'],item['origin']))
                    else:
                        return None
                actions = normalize_light_actions(edges, witnesses, start=window.start,
                                                   end=window.end, zone_lights=comparable)
                # Known Recorder samples alone do not prove complete coverage.
                # An independent typed exact-scope attestation is mandatory for
                # absence and training/holdout; trusted action evidence remains visible.
                covered = qualified_lights(window.coverage, scope=scope, start=window.start,
                                           end=window.end, eligible=comparable, edges=edges)
                episodes.append(LightOpportunity(window.start, comparable, actions,
                                                complete_lights=covered))
            return ScopedLightEvidence(report.zone_lights, report.rule_targets, report.group_members, tuple(episodes))
        except (ValueError, TypeError, KeyError, AttributeError):
            return None
    return read
