#!/usr/bin/env python3
"""Compare observed offline PS-020 results (JSON on stdin) with the fixture oracle."""
import json
from pathlib import Path
import sys


FIXTURE = Path(__file__).resolve().parents[1] / 'pilotsuite/tests/fixtures/ps020_zone_binding.json'


def main():
    fixture = json.loads(FIXTURE.read_text(encoding='utf-8'))
    cases = fixture['cases']
    try:
        actual = json.load(sys.stdin)
    except ValueError as exc:
        print(f'Ungültiger Ist-Beleg: {exc}', file=sys.stderr)
        return 1
    if not isinstance(actual, dict) or actual.keys() != cases.keys():
        print(f'Ist-Beleg muss genau diese Fälle enthalten: {", ".join(cases)}', file=sys.stderr)
        return 1

    errors = []
    for case, steps in cases.items():
        observations = actual[case]
        if not isinstance(observations, list) or len(observations) != len(steps):
            errors.append(f'{case}: erwartet {len(steps)} Einlesevorgänge')
            continue
        for index, (step, observed) in enumerate(zip(steps, observations), 1):
            label = f'{case}[{index}]'
            expected = fixture['expected_observations'][step['expected']]
            if not isinstance(observed, dict):
                errors.append(f'{label}: Beobachtungsobjekt fehlt')
                continue
            for key in sorted(observed.keys() - expected.keys()):
                errors.append(f'{label}.{key}: unerwartetes Feld')
            for key, value in expected.items():
                if key not in observed:
                    errors.append(f'{label}.{key}: Pflichtbeobachtung fehlt')
                elif observed[key] != value:
                    errors.append(f'{label}.{key}: Soll {value!r}; Ist {observed[key]!r}')
    if errors:
        print('\n'.join(errors), file=sys.stderr)
        return 1
    print(f'PS-020 Soll/Ist: {len(cases)} Fälle, {sum(map(len, cases.values()))} Einlesevorgänge stimmen überein.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
