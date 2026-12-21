import importlib.util
import sys
import unittest
from datetime import datetime,timedelta,timezone
from pathlib import Path
from types import SimpleNamespace as N

ROOT=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action'


def load(name):
    spec=importlib.util.spec_from_file_location('fixture_'+name,ROOT/(name+'.py'))
    module=importlib.util.module_from_spec(spec)
    sys.modules[spec.name]=module
    spec.loader.exec_module(module)
    return module


start=load('manual_light_observation').start_manual_light_observation
Witnesses=load('manual_light_witnesses').ManualLightWitnesses
T=datetime(2026,12,21,7,tzinfo=timezone.utc)
LAMP='light.desk'


class ObservationFixture(unittest.TestCase):
    def setUp(self):
        self.log=Witnesses()
        self.live=True
        self.stops=[]
        self.time=T+timedelta(seconds=5)
        self.ctx=N(id='exact',user_id='actor',parent_id=None)
        self.log.record_submitted(actor='actor',zone='work',entity=LAMP,context=self.ctx,started=T+timedelta(seconds=1))
        self.read,self.close=start(actor='actor',zone='work',lights=frozenset({LAMP}),start=T,
            end=T+timedelta(minutes=10),now=lambda:self.time,still_authorized=lambda:self.live,
            witnesses=self.log,subscribe=self.subscribe,expire=self.expire)

    def subscribe(self,entities,callback):
        self.assertEqual(entities,(LAMP,))
        self.emit=callback
        return lambda:self.stops.append('subscription')

    def expire(self,seconds,callback):
        self.assertGreater(seconds,0)
        self.end=callback
        return lambda:self.stops.append('expiry')

    def event(self,ctx=None,entity=LAMP,restored=False):
        old=N(entity_id=entity,state='off',attributes={})
        new=N(entity_id=entity,state='on',attributes={'restored':restored},context=ctx or self.ctx,last_updated=self.time)
        return N(data={'entity_id':entity,'old_state':old,'new_state':new})

    def test_exact_context_and_earlier_witness_only(self):
        self.emit(self.event(N(id='different',user_id='actor',parent_id=None)))
        self.emit(self.event(N(id='exact',user_id='foreign',parent_id=None)))
        self.emit(self.event(entity='light.foreign'))
        self.emit(self.event(restored=True))
        self.assertEqual(self.read(),())
        self.emit(self.event())
        self.emit(self.event())
        self.assertEqual(len(self.read()),1)
        self.assertEqual(self.read()[0]['context_id'],'exact')
        self.assertNotIn('actor',self.read()[0])

    def test_revocation_or_expiry_clears_and_stops_once(self):
        self.emit(self.event())
        self.live=False
        self.assertEqual(self.read(),())
        self.emit(self.event())
        self.end()
        self.close()
        self.assertEqual(self.stops,['subscription','expiry'])

    def test_timer_expiry_clears_without_polling(self):
        self.emit(self.event())
        self.end()
        self.assertEqual(self.read(),())
        self.assertEqual(self.stops,['subscription','expiry'])
