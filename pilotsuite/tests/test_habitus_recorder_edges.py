from datetime import datetime, timezone
import importlib.util
from pathlib import Path
import unittest

SOURCE = Path(__file__).resolve().parents[2] / 'custom_components/pilotsuite_single_action/habitus_recorder_edges.py'
spec = importlib.util.spec_from_file_location('habitus_recorder_edges', SOURCE)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
extract = module.scoped_light_recorder_edges


class ScopedRecorderTests(unittest.TestCase):
    def time(self, hour):
        return datetime(2026, 12, 21, hour, tzinfo=timezone.utc)

    def state(self, hour, state, *, entity='light.a', context='exact-ctx', **attrs):
        return {'entity_id':entity,'state':state,'last_updated':self.time(hour).isoformat(),
                'context':{'id':context,'user_id':'not_returned'},'attributes':attrs}

    def test_scoped_exact_context_without_attribution(self):
        rows = {'light.a':[self.state(7,'off'),self.state(9,'on')],
                'light.foreign':[self.state(9,'on',entity='light.foreign')]}
        self.assertEqual(extract(rows, {'light.a'}, self.time(8), self.time(10),
                                 verified_contexts={('light.a',self.time(9),'exact-ctx')}), {
            'edges':[{'entity':'light.a','at':self.time(9).isoformat(),
                      'before':'off','after':'on','context_id':'exact-ctx'}],
            'incomplete_entities':[]})

    def test_gaps_and_restored_do_not_produce_edge(self):
        rows = {'light.a':[self.state(7,'off'),self.state(8,'unavailable'),
                           self.state(9,'on',restored=True),self.state(10,'on')]}
        self.assertEqual(extract(rows, {'light.a','light.missing'}, self.time(8), self.time(11)),
                         {'edges':[],'incomplete_entities':['light.a','light.missing']})

    def test_wrong_identity_or_order_rejected(self):
        for series in ([self.state(9,'on',entity='light.foreign')],
                       [self.state(9,'on'),self.state(8,'off')]):
            with self.assertRaises(ValueError):
                extract({'light.a':series}, {'light.a'}, self.time(8), self.time(10))

    def test_history_placeholder_is_not_context_and_window_start_is_baseline(self):
        rows={'light.a':[self.state(7,'off'),self.state(8,'on'),
                         self.state(9,'off'),self.state(10,'on')]}
        self.assertEqual(extract(rows,{'light.a'},self.time(8),self.time(11))['edges'],
           [{'entity':'light.a','at':self.time(10).isoformat(),
             'before':'off','after':'on','context_id':None}])
        got=extract(rows,{'light.a'},self.time(8),self.time(11),
                    verified_contexts={('light.other',self.time(10),'exact-ctx'),
                                       ('light.a',self.time(9),'exact-ctx')})
        self.assertIsNone(got['edges'][0]['context_id'])
