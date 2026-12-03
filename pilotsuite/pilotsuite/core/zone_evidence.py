"""Read-only PS-022 projections. A request receipt is not a state observation."""

from dataclasses import dataclass
from math import isfinite
from typing import TypeGuard

from .presence_kernel import timestamp
from .scoped_chat_evidence import identifier


@dataclass(frozen=True)
class Observation:
    zone: str
    revision: int
    source: str
    at: str
    value: str | float


@dataclass(frozen=True)
class Optical:
    quantity: str
    target_status: str = 'prepared'
    target: float | None = None
    measurement: Observation | None = None
    calibration: str = 'unconfirmed'
    own_light: bool | None = None


@dataclass(frozen=True)
class Change:
    zone: str
    revision: int
    key: str
    source: str
    preview: str
    requested: str
    requested_at: str


@dataclass(frozen=True)
class Readback:
    observation: Observation
    request_key: str


MAX_SAMPLE_AGE = 120


def age_seconds(now, at):
    start, end = timestamp(at), timestamp(now)
    return round(end - start, 3) if start is not None and end is not None and end >= start else None


def _sample(sample, zone, revision, now):
    if (not isinstance(sample, Observation) or sample.zone != zone or type(sample.revision) is not int
            or sample.revision != revision or not identifier(sample.source)):
        return None
    age = age_seconds(now, sample.at)
    if age is None or age > MAX_SAMPLE_AGE:
        return None
    return dict(value=sample.value, source=sample.source, at=sample.at, age_seconds=age)


def _number(value: object) -> TypeGuard[int | float]:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and 0 <= value <= 1e9 and isfinite(value)


def project_optical(profile, zone, revision, now):
    if not isinstance(profile, Optical) or profile.quantity not in ('illumination', 'illuminance'):
        return None
    percent = profile.quantity == 'illumination'
    # Native 0 lx in a prepared target is not a signed-off target. Measurement zero is independent.
    target = profile.target
    if not (profile.target_status == 'confirmed' and _number(target)
            and (target <= 100 if percent else target > 0)):
        target = None
    sample = _sample(profile.measurement, zone, revision, now)
    value = sample['value'] if sample is not None else None
    if not _number(value):
        sample = None
    quotient = None
    if target is None:
        assessment = 'target_open'
    elif percent and target == 0:
        assessment = 'zero_percent'
    elif percent:
        # No qualified same-meter, same-lamps, comparable-background E0/E100 pair is admitted here.
        assessment = 'reference_missing'
    elif not _number(value):
        assessment = 'measurement_missing'
    else:
        assessment = 'measured'
        ratio = value / target
        quotient = ratio if isfinite(ratio) else None
    return dict(quantity=profile.quantity, unit='%' if percent else 'lx',
                target_status='confirmed' if target is not None else 'open', target=target,
                measurement=sample, assessment=assessment, quotient=quotient,
                reference='missing' if percent else 'not_required',
                calibration='draft' if profile.calibration == 'draft' else 'unconfirmed',
                own_light=profile.own_light if type(profile.own_light) is bool else None)


def project_change(change, receipt, zone, revision, now):
    if (not isinstance(change, Change) or change.zone != zone or type(change.revision) is not int
            or change.revision != revision or not identifier(change.key) or not identifier(change.source)
            or change.preview not in ('on', 'off') or change.requested not in ('on', 'off')
            or age_seconds(now, change.requested_at) is None):
        return None
    candidate = _sample(receipt.observation, zone, revision, now) if isinstance(receipt, Readback) else None
    if candidate is not None and not (receipt.request_key == change.key and candidate['source'] == change.source
            and candidate['value'] == change.requested and (age_seconds(candidate['at'], change.requested_at) or 0) > 0):
        candidate = None
    return dict(preview=change.preview, requested=change.requested, requested_at=change.requested_at,
                source=change.source, status='confirmed' if candidate is not None else 'unconfirmed', confirmed=candidate)
