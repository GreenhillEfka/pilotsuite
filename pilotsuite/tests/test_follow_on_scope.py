from copy import deepcopy
import unittest

from pilotsuite.core.follow_on_scope import exact_override_free_delay


class TestFollowOnScope(unittest.TestCase):
    def test_accepts_only_direct_constant_delay(self):
        anchor = 'binary_sensor.fixture'
        data = {'triggers': [{'trigger':'state','entity_id':anchor,'to':'off','for':{'minutes':5}}],
                'actions':[{'action':'light.turn_off','target':{'entity_id':'light.fixture'}}]}
        self.assertEqual(exact_override_free_delay(data, anchor), (300, 'light.fixture'))
        self.assertIsNone(exact_override_free_delay(data, 'binary_sensor.different'))
        for source in ('{{ states("input_number.fixture") }}', {'minutes':True}, {'seconds':0}, {'hours':25}):
            candidate = deepcopy(data)
            candidate['triggers'][0]['for'] = source
            self.assertIsNone(exact_override_free_delay(candidate, anchor))
        self.assertIsNone(exact_override_free_delay(dict(data,conditions=[]), anchor))
        self.assertIsNone(exact_override_free_delay(dict(data,actions=[{'action':'light.turn_off',
            'target':{'area_id':'unverified'}}]), anchor))
