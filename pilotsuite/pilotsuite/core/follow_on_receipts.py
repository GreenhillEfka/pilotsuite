"""Compile normalized, operator-reviewed receipts; never infer causal joins by time.

Receipt normalization and source authenticity belong to the exporting reader.
The compiler deliberately rejects recorder-only or unlinked observations.
"""
from dataclasses import dataclass
from datetime import datetime, timedelta

from .follow_on_advisory import Episode, Scope


@dataclass(frozen=True)
class NativeOff:
    scope: Scope
    run: str
    departure: datetime
    dispatch: datetime
    branch: str
    target: str
    action_context: str


@dataclass(frozen=True)
class DeviceOff:
    scope: Scope
    target: str
    time: datetime
    parent_action_context: str
    changed_from_on: bool


@dataclass(frozen=True)
class Coverage:
    scope: Scope
    start: datetime
    end: datetime
    signal: str
    vacant: bool
    uninterrupted: bool
    manual_or_protected: bool
    first_return: datetime | None = None


def compile_episode(scope: Scope, *, anchor: str, independent_signal: str,
                    output: str, current_seconds: int, native: NativeOff,
                    device: DeviceOff, coverage: Coverage) -> Episode | None:
    """Combine exact-identity trace, device state transition and independent coverage."""
    ids = (anchor, independent_signal, output, native.run, native.action_context)
    if (not all(isinstance(s, str) and 0 < len(s) <= 128 for s in ids)
            or not anchor.startswith('binary_sensor.') or not independent_signal.startswith('binary_sensor.')
            or independent_signal == anchor or not output.startswith('light.')
            or not native.scope == device.scope == coverage.scope == scope
            or native.branch != 'action/0' or native.target != output or device.target != output
            or device.parent_action_context != native.action_context or device.changed_from_on is not True
            or coverage.signal != independent_signal or coverage.vacant is not True
            or coverage.uninterrupted is not True or coverage.manual_or_protected is not False
            or type(current_seconds) is not int or not 1 <= current_seconds <= 86400):
        return None
    stamps = [coverage.start, native.departure, native.dispatch, device.time, coverage.end]
    if coverage.first_return is not None:
        stamps.append(coverage.first_return)
    if any(not isinstance(t, datetime) or t.utcoffset() is None for t in stamps):
        return None
    if (native.dispatch - native.departure != timedelta(seconds=current_seconds)
            or not coverage.start <= native.departure < native.dispatch <= device.time <= coverage.end
            or coverage.first_return is not None and coverage.first_return <= coverage.end):
        return None
    return Episode(scope, native.run, native.departure, native.dispatch, device.time,
                   coverage.end, True, True, False, coverage.first_return)
