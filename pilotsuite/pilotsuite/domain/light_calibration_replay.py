"""Read-only comparison of a legacy lux threshold with a calibrated coverage target.

Only comparable historical starts are compared. Calibration and evidence for
sensor self-light exclusion must be supplied by a trusted zone adapter.
"""
from collections import Counter
from dataclasses import dataclass
from math import isfinite
from .zone_light_policy import decide


@dataclass(frozen=True)
class Sample:
    event: str
    present: bool | None
    dynamic: bool | None
    override: bool | None
    raw_lux: float | None
    coverage_percent: float | None
    sensor_fresh: bool | None
    self_light_excluded: bool | None
    profile_revision: str | None


def _numeric(value, max_exclusive):
    return type(value) in (float,int) and 0<=value<max_exclusive and isfinite(value)


def compare(samples, *, profile_revision, old_lux, new_target):
    """Report differences, not approval to migrate. Never issue a service call."""
    if (type(samples) not in (tuple,list) or len(samples)>5000
            or type(profile_revision) is not str or not 1<=len(profile_revision)<=128
            or not _numeric(old_lux,1e9) or not _numeric(new_target,101) or new_target>100):
        raise ValueError('invalid calibration comparison')
    counts = Counter()
    for row in samples:
        if type(row) is not Sample or row.event not in ('entry','became_dark'):
            counts['unsupported_event']+=1
        elif row.present is not True:
            counts['presence_unconfirmed']+=1
        elif row.override is not False:
            counts['manual_scene_or_unknown']+=1
        elif row.dynamic is not True:
            counts['dynamic_inactive_or_unknown']+=1
        elif row.profile_revision!=profile_revision:
            counts['profile_unverified']+=1
        elif row.sensor_fresh is not True or row.self_light_excluded is not True:
            counts['sensor_not_comparable']+=1
        elif (not _numeric(row.raw_lux,1e9) or not _numeric(row.coverage_percent,101)
              or row.coverage_percent>100):
            counts['reading_missing']+=1
        else:
            old=row.raw_lux<old_lux
            new=decide(event=row.event,present=True,dynamic=True,mood=False,override=False,
                       target=new_target,coverage=row.coverage_percent).base=='on'
            counts['same_on' if old and new else 'same_keep' if not old and not new
                   else 'new_starts_less_often' if old else 'new_starts_more_often']+=1
    compared=sum(counts[key] for key in ('same_on','same_keep','new_starts_less_often','new_starts_more_often'))
    return {'considered':len(samples),'comparable':compared,'counts':dict(sorted(counts.items())),
            'migration_authorized':False}
