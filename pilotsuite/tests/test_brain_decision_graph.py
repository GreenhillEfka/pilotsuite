"""Decision graph does not infer a rule trace or device effect from timing."""
import unittest

from pilotsuite.core.brain_decision_graph import project_decision_graph


class BrainDecisionGraphTest(unittest.TestCase):
    def test_device_report_is_not_a_causal_join_even_at_same_time(self):
        scope = dict(mode='recording', zone_id='z', area_id='a', signal='binary_sensor.demo')
        base = dict(timestamp='2026-01-01T10:00:00Z', text='fixture')
        rows = [dict(base, kind='sensor', source='native.sensor'), dict(base, kind='device', source='native.report')]
        graph = project_decision_graph(scope, rows)
        self.assertEqual([row['kind'] for row in graph['events']], ['neuron', 'output_report'])
        self.assertEqual(graph['edges'], [])
        self.assertEqual(graph['cluster']['theme'], 'unclassified')
        self.assertEqual(graph['output_effect'], 'unconfirmed')
        graph = project_decision_graph(scope, [*rows, dict(base, kind='trace', source='native.trace')])
        self.assertEqual(len(graph['edges']), 1)
        self.assertEqual(graph['edges'][0]['to'], 'synapse')
        self.assertEqual(graph['output_effect'], 'unconfirmed')
        self.assertEqual(project_decision_graph(scope, [])['events'], [])
