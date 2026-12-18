from datetime import datetime, UTC
import unittest
from pilotsuite.core.routine_event import RoutineObserver
from pilotsuite.core.routine_discovery import RoutineScope

T = datetime(2026,1,1,5,45,tzinfo=UTC).timestamp()
SCOPE = RoutineScope('sample',1,'binary_sensor.sample','light.sample','a'*64)
def state(entity, before, after, offset=0, ctx='exact'):
    return {'entity_id':entity,'old_state':{'state':before},'new_state':{'state':after,
             'last_changed':datetime.fromtimestamp(T+offset,UTC).isoformat(),
             'context':{'id':ctx,'user_id':'one'}}}
def service(ctx='exact'):
    return dict(domain='light',service='turn_on',service_data={'entity_id':SCOPE.output_id},
                context={'id':ctx,'user_id':'one'})

class RoutineEventTests(unittest.TestCase):
    def begin(self):
        ob = RoutineObserver(SCOPE,'Europe/Berlin')
        ob.seed_output('off')
        ob.state(state(SCOPE.input_id,'off','on'),T)
        return ob
    def test_exact_context_and_local_phase(self):
        ob = self.begin()
        ob.service(service(),T+1)
        ob.state(state(SCOPE.output_id,'off','on',2),T+2)
        ep, = ob.expire(T+30)
        self.assertEqual((ep.status,ep.period),('manual_on','morning'))
        self.assertNotIn('exact',repr(ep))
    def test_proximity_does_not_count_and_unsettled_call_invalidates_negative(self):
        for mutate in ('wrong','unconfirmed'):
            ob = self.begin()
            ob.service(service('other'),T+1)
            if mutate == 'wrong':
                ob.state(state(SCOPE.output_id,'off','on',2),T+2)
            self.assertEqual(ob.expire(T+30)[0].status,'unknown')
    def test_observed_negative_versus_disconnect_and_native(self):
        self.assertEqual(self.begin().expire(T+30)[0].status,'observed_no_action')
        self.assertEqual(self.begin().disconnect(T+15)[0].status,'unknown')
        ob = self.begin()
        ob.native(T+4)
        self.assertEqual(ob.expire(T+30)[0].status,'native_action')
