"""Future trusted source contract, deliberately no Recorder adapter or runtime."""
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import reference_band_fixture_loader as loader

ROOT=Path(__file__).resolve().parent
mod=loader.load_contract()
project=mod['project_reference_band'];slots=mod['reference_slots']
BEFORE={'entity':'sensor.temp','registry_id':'a'*32,'statistic_id':'sensor.temp','unit':'°C','epoch':'b'*64,
        'now':datetime(2026,1,7,9,30,tzinfo=timezone.utc),'timezone_name':'Europe/Berlin'}
UNKNOWN={'basis':'same_local_hour_weekday_weekend_28_days','status':'unknown'}


def rows(**overrides):
    args={**BEFORE,**overrides}
    return [{**{key:args[key] for key in ('entity','registry_id','statistic_id','unit','epoch')},
             'start':start,'end':end,'mean':i,'complete':True}
            for i,(_,start,end) in enumerate(slots(args['now'],args['timezone_name'])['slots'])]


class ReferenceBandTests(unittest.TestCase):
    def test_exact_weekday_hour_and_descriptive_quartiles(self):
        scope=slots(BEFORE['now'],BEFORE['timezone_name'])
        self.assertEqual((scope['local_hour'],scope['day_group'],len(scope['slots'])),(10,'weekday',20))
        self.assertTrue(all(start.hour==9 and end-start==timedelta(hours=1) for _,start,end in scope['slots']))
        payload=rows();before=deepcopy(payload)
        value=project(payload,**BEFORE)
        self.assertEqual(value,{'basis':UNKNOWN['basis'],'status':'observed','unit':'°C','local_hour':10,
            'day_group':'weekday','independent_days':20,'band_method':'inclusive_empirical_quartiles_of_hourly_means',
            'lower':4.75,'median':9.5,'upper':14.25})
        self.assertEqual(project(list(reversed(payload)),**BEFORE),value)
        self.assertEqual(payload,before)
        self.assertFalse(mod['REFERENCE_BAND_READY'])

    def test_weekend_dst_missing_and_repeated_slots_skipped(self):
        for now,excluded in ((datetime(2026,4,4,0,30,tzinfo=timezone.utc),'2026-03-29'),
                             (datetime(2026,11,1,1,30,tzinfo=timezone.utc),'2026-10-25')):
            args={**BEFORE,'now':now}
            scope=slots(now,args['timezone_name'])
            self.assertEqual((scope['local_hour'],scope['day_group'],len(scope['slots'])),(2,'weekend',7))
            self.assertNotIn(excluded,[day for day,_,_ in scope['slots']])
            self.assertEqual(project(rows(now=now),**args)['independent_days'],7)
        self.assertIsNone(slots(datetime(2026,10,25,0,30,tzinfo=timezone.utc),'Europe/Berlin'))
        self.assertIsNone(slots(datetime(2026,10,25,1,30,tzinfo=timezone.utc),'Europe/Berlin'))

    def test_missing_duplicate_unattested_or_wrong_epoch_never_filled(self):
        payload=rows()
        for bad in (payload[:-1], payload+[payload[0]], [], None,
                    [dict(payload[0],mean=None),*payload[1:]], [dict(payload[0],mean=True),*payload[1:]],
                    [dict(payload[0],mean=float('nan')),*payload[1:]], [dict(payload[0],mean=10**1000),*payload[1:]],
                    [dict(payload[0],complete=False),*payload[1:]], [dict(payload[0],unit='°F'),*payload[1:]],
                    [dict(payload[0],epoch='c'*64),*payload[1:]], [dict(payload[0],registry_id='c'*32),*payload[1:]],
                    [dict(payload[0],statistic_id='sensor.other'),*payload[1:]],
                    [dict(payload[0],start=payload[0]['start']+timedelta(minutes=30)),*payload[1:]]):
            self.assertEqual(project(bad,**BEFORE),UNKNOWN)
        for override in ({'statistic_id':'external:temp'},{'registry_id':'invalid'},{'epoch':None},
                         {'timezone_name':'unknown/zone'},{'unit':' °C'},{'now':datetime(2026,1,7)}):
            self.assertEqual(project(payload,**{**BEFORE,**override}),UNKNOWN)

    def test_zero_and_negative_means_are_values_not_gaps(self):
        payload=[dict(item,mean=-5 if i<10 else 0) for i,item in enumerate(rows())]
        value=project(payload,**BEFORE)
        self.assertEqual((value['lower'],value['median'],value['upper']),(-5,-2.5,0))


class SensorHourAdmissionTests(unittest.TestCase):
    def setUp(self):
        from dataclasses import replace
        self.replace=replace
        scope=mod['SensorHourScope']('actor','session','binary_sensor.zone','sensor.temp','a'*32,'b'*64,'°C','c'*64)
        self.witness=mod['SensorHourWitness'](scope,scope,42,42,True,True,True,True,True,True,True,True)
        self.start=datetime(2026,1,1,10,tzinfo=timezone.utc)
        self.end=self.start+timedelta(hours=1)
        self.base=mod['NumericState']('sensor.temp','°C',self.start-timedelta(minutes=2),0)
        self.middle=mod['NumericState']('sensor.temp','°C',self.start+timedelta(minutes=30),20)
        self.final=mod['NumericState']('sensor.temp','°C',self.start+timedelta(minutes=45),-10)
        self.journal=(mod['NumericEdge'](self.base,self.middle),mod['NumericEdge'](self.middle,self.final))
        self.recorder=(self.replace(self.base,at=self.start),self.middle,self.final)

    def admit(self,**changes):
        args={'witness':self.witness,'start':self.start,'end':self.end,'baseline':self.base,
              'final':self.final,'journal':self.journal,'committed':self.recorder}
        args.update(changes)
        return mod['admit_sensor_hour'](**args)

    def test_exact_time_weighted_reported_state_and_no_raw_persistence(self):
        expected={'entity':'sensor.temp','registry_id':'a'*32,'statistic_id':'sensor.temp','unit':'°C',
                  'epoch':'b'*64,'start':self.start,'end':self.end,'mean':2.5,'complete':True}
        self.assertEqual(self.admit(),expected)
        self.assertEqual(self.admit(committed=(self.base,self.middle,self.final)),expected)
        self.assertEqual(self.admit(final=self.base,journal=(),committed=(self.base,))['mean'],0)
        self.assertFalse(mod['REFERENCE_BAND_READY'])

    def test_any_authority_identity_reporting_or_recorder_gap_denies(self):
        for flag in ('opted_in','authority_continuous','registry_epoch_continuous','recorder_run_continuous',
                     'recorder_filter_continuous','journal_complete','recorder_committed','source_reporting_continuous'):
            self.assertIsNone(self.admit(witness=self.replace(self.witness,**{flag:False})))
            self.assertIsNone(self.admit(witness=self.replace(self.witness,**{flag:1})))
        for key,value in (('actor','other'),('session','other'),('anchor','binary_sensor.other'),
                          ('entity','sensor.other'),('registry_id','d'*32),('epoch','d'*64),
                          ('unit','°F'),('revision','d'*64)):
            self.assertIsNone(self.admit(witness=self.replace(self.witness,
                after=self.replace(self.witness.after,**{key:value}))))
        self.assertIsNone(self.admit(witness=self.replace(self.witness,end_run=43)))
        self.assertIsNone(self.admit(end=self.end-timedelta(seconds=1)))

    def test_numeric_unknown_mixed_units_duplicate_missing_stale_boundaries(self):
        for altered in (self.replace(self.middle,value=float('nan')),self.replace(self.middle,value=True),
                        self.replace(self.middle,unit='°F'),self.replace(self.middle,restored=True),
                        self.replace(self.middle,assumed=True),self.replace(self.middle,entity='sensor.other')):
            self.assertIsNone(self.admit(committed=(self.recorder[0],altered,self.final)))
        self.assertIsNone(self.admit(committed=self.recorder[:-1]))
        self.assertIsNone(self.admit(committed=(self.recorder[0],self.middle,self.middle)))
        self.assertIsNone(self.admit(committed=(self.replace(self.base,at=self.start+timedelta(seconds=1)),self.middle,self.final)))
        self.assertIsNone(self.admit(final=self.middle))
        self.assertIsNone(self.admit(journal=tuple(reversed(self.journal))))
        wrong_edge=mod['NumericEdge'](self.replace(self.base,value=99),self.middle)
        self.assertIsNone(self.admit(journal=(wrong_edge,self.journal[1])))


class BundledLoaderTests(unittest.TestCase):
    def test_namespace_removed_and_exact_contract_is_inert(self):
        isolated=loader.load_contract()
        self.assertIs(isolated['REFERENCE_BAND_READY'],False)
        self.assertNotIn(isolated['SensorHourScope'].__module__,sys.modules)
        self.assertEqual(isolated['SensorHourScope'].__module__,isolated['NumericState'].__module__)
    def test_tampering_is_rejected_before_execution_even_under_optimization(self):
        with tempfile.TemporaryDirectory() as tmp:
            changed=Path(tmp)/'altered.py'
            changed.write_bytes(b'raise RuntimeError("unapproved fixture executed")\n')
            with patch.object(loader,'FIXTURE',changed):
                with self.assertRaisesRegex(ValueError,'exact bundled'):
                    loader.load_contract()
            script=('import pathlib,sys; import reference_band_fixture_loader as L\n'
                    'L.FIXTURE=pathlib.Path(sys.argv[1])\n'
                    'try: L.load_contract()\n'
                    'except ValueError: sys.exit(0)\n'
                    'raise SystemExit(1)\n')
            result=subprocess.run([sys.executable,'-O','-c',script,str(changed)],cwd=ROOT,capture_output=True,timeout=10)
            self.assertEqual(result.returncode,0,result.stderr.decode())
