"""Project the specifically reviewed static receipt plus authored synthetic observations.

Usage: python3 -B scripts/build_soundcloud_fixture.py Quittung-complete.json > new.json
The product never runs the upstream reader or opens a SelectionStore for this path.
"""
import hashlib
import json
from pathlib import Path
import sys

REVIEW_RECEIPT = 'c9f33c02f914539361c5677489fe7679d1f95acbd2b7e2bd98a94ea7911d5671'


def project(data):
    if hashlib.sha256(data).hexdigest() != REVIEW_RECEIPT:
        raise ValueError('Expected the byte-exact receipt independently accepted in run 254')
    receipt = json.loads(data)
    proof = receipt['evidence']
    (link,) = proof['zone_rule_links']
    rule = link['resolved']['entity_id']
    (script,) = (edge for edge in proof['rule_links'] if edge['origin']['entity_id'] == rule)
    (media,) = (edge for edge in proof['rule_links'] if edge['origin']['entity_id'] == script['target']['entity_id']
                and edge['service'] == 'media_player.media_pause')
    return {'schema': receipt['schema'], 'scope': receipt['scope'], 'origin': proof['origin'],
            'zone_rule_link': link, 'rule_links': [script, media]}


def capture(static):
    cases = []
    path, media = static['rule_links']
    zone = static['zone_rule_link']['source']
    scope = {'customer': '77dfc1367ebb46a0a60ea257b6938036', 'instance': 'c27f1659b2254da4ac798eb3f713d452',
             'registry_instance': 'synthetic-ha', 'zone_id': zone['zone_id'], 'zone_revision': zone['revision']}
    # Keep the existing two case identities; add an independent rejection between them.
    for i, minute in ((1, 0), (3, 5), (2, 10)):
        def identifier(offset):
            return f'{i * 100 + offset:032x}'

        def at(second):
            return f'2026-11-20T12:{minute:02}:{second:02}Z'

        def observation(kind, offset, **body):
            return {'id': identifier(offset), 'at': at(offset), 'source_id': identifier(offset+30),
                    'source_revision': identifier(offset+40), 'kind': kind, **body}

        rows = [observation('media_branch', 1, run=identifier(20), branch=identifier(21),
                            step='pause_output', rule_revision=path['origin']['rule_revision']),
                observation('media_call', 2, run=identifier(20), branch=identifier(21),
                            rule_revision=path['origin']['rule_revision'],
                            script_revision=media['origin']['rule_revision'],
                            service=media['service'], target=media['target'])]
        if i == 1:
            rows.append(observation('media_report', 3, call=identifier(2), target=media['target'], state='paused'))
        elif i == 3:
            rows.append(observation('media_report_rejected', 3, call=identifier(2),
                                    target=media['target'], state='pause_rejected'))
        cases.append({'id': identifier(10), 'window': identifier(11), 'start': at(0), 'end': at(9),
                      'assignment': identifier(0), 'scope': scope, 'observations': rows})
    return {'schema': 'pilotsuite-soundcloud-lab-v1', 'captured_at': '2026-11-20T12:15:00Z',
            'review_receipt_sha256': REVIEW_RECEIPT, 'static': static, 'cases': cases}


if __name__ == '__main__':
    print(json.dumps(capture(project(Path(sys.argv[1]).read_bytes())), ensure_ascii=True, indent=2, sort_keys=True))
