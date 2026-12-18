"""Bounded decision graph from already admitted Brain playback rows.

A reported output remains separate; it is not attribution or physical effect.
This projection never reads Home Assistant or infers joins from timestamps.
"""
SCHEMA = 'pilotsuite-decision-graph/1'


def project_decision_graph(scope, rows, *, theme='unclassified'):
    kinds = {'sensor': 'neuron', 'trace': 'synapse', 'device': 'output_report'}
    events = {kinds[row['kind']]: {
        'kind': kinds[row['kind']], 'ref': row['source'], 'observed_at': row['timestamp'],
        'description': row['text'],
    } for row in rows}
    return {
        'schema': SCHEMA, 'mode': scope['mode'],
        'cluster': {'zone_id': scope['zone_id'], 'area_id': scope['area_id'],
                    'theme': theme, 'signal': scope['signal']},
        'events': [events[slot] for slot in kinds.values() if slot in events],
        'edges': [{'kind': 'trace_attested_branch', 'from': 'neuron', 'to': 'synapse'}]
                 if {'neuron', 'synapse'} <= events.keys() else [],
        'output_effect': 'unconfirmed',
    }
