import unittest
from typing import Any
from copy import deepcopy
from pilotsuite.core.zone_light_configuration import project_zone_light_configuration, revision
from pilotsuite.core.zone_afterrun import project_afterrun
import test_habitus_afterrun


class RuleSeparationTest(unittest.IsolatedAsyncioTestCase):
    async def case(self, reverse, fault):
        fixture = test_habitus_afterrun.AfterrunTest()
        fixture.setUp()
        inv, zone, snapshot = fixture.inventory, fixture.zone, fixture.snapshot
        anchor, timer, rule = fixture.anchor, fixture.timer, fixture.rule
        light = 'automation.aaa' if reverse else 'automation.zzz'
        target, meter, knob = 'light.garden', 'sensor.sky', 'input_number.level'
        inv['native_objects'].append(dict(inv['native_objects'][0], entity_id=light))
        zone['physical_inventory']['entities'].append(dict(id=target, relations=[dict(kind='native_membership')]))
        for eid, value, attrs in [(light,'on',{}), (target,'off',{}), (meter,'25',{'device_class':'illuminance','unit_of_measurement':'lx'}),
                                  (knob,'2',dict(min=0,max=10,step=1,unit_of_measurement='lx'))]:
            snapshot['entities'].append(dict(entity_id=eid, id=f"{len(snapshot['entities']):032x}", platform=eid.split('.')[0], unique_id=eid))
            snapshot['states'].append(dict(entity_id=eid,state=value,attributes=attrs))
        cfg: dict[str, Any] = {'mode':'single','triggers':[{'trigger':'numeric_state','entity_id':meter,'below':knob}],
               'conditions':[{'condition':'state','entity_id':anchor,'state':'on'}],
               'actions':[{'action':'light.turn_on','target':{'entity_id':target}}]}
        action=cfg['actions'][0]
        if fault=='other_branch': cfg['actions'].append(deepcopy(fixture.call))
        if fault=='dynamic': action['target']['entity_id']='{{ trigger.entity_id }}'
        if fault=='indirect': action.update(action='script.turn_on',target={'entity_id':'script.test'})
        if fault=='timer': action.update(action='timer.start',target={'entity_id':timer})
        if fault=='list': action['target']['entity_id']=[target,timer]
        if fault=='alias': cfg['action']=[fixture.call]
        if fault=='data': action['data']={'entity_id':timer}
        if fault=='unknown': cfg['actions']=[]
        if fault=='no_target': action.pop('target')

        if fault=='blueprint': cfg['use_blueprint']={'path':'unresolved.yaml'}
        if fault=='other_zone': cfg['conditions'][0]['entity_id']='binary_sensor.elsewhere'
        if fault=='foreign': action['target']['entity_id']='light.other'
        if fault=='disabled': zone['physical_inventory']['entities'][-1]['disabled']=True
        if fault=='no_step': snapshot['states'][-1]['attributes'].pop('step')
        if fault=='group': snapshot['entities'][-3]['platform']='group'
        if fault=='template': snapshot['entities'][-3]['platform']='template'
        if fault=='forward': snapshot['states'][-3]['attributes']['entity_id']=['light.other']
        configs={rule:fixture.cfg,light:None if fault=='missing' else cfg}
        async def read(eid):return configs[eid]
        await project_zone_light_configuration(inv,snapshot,read)
        panel=zone['light_configuration']
        if fault in ('missing_revision','changed_revision','mismatched_revision','changed_config','timer_revision'):
            record,=[r for r in panel['rules'] if r['automation']==(rule if fault=='timer_revision' else light)]
            if fault=='missing_revision': record.pop('revision')
            if fault in ('changed_revision','timer_revision'): record['revision']='a'*64
            if fault=='mismatched_revision':panel['entries'][0]['range']['revision']='b'*64
            if fault=='changed_config':cfg['actions'].append(deepcopy(fixture.call))
            project_afterrun(inv,configs,{x['entity_id']:x for x in snapshot['states']},revision,
                             {x['entity_id']:x for x in snapshot['entities']})
        result=panel['afterrun']
        self.assertEqual(result['remaining_seconds'],47)
        if fault:
            self.assertNotIn('setting',result)
            self.assertNotIn('separation',result)
        else:
            self.assertEqual(result.get('setting',{}).get('value'),7)
            self.assertEqual(result['separation'],dict(automation=light,revision=revision(cfg),timer_revision=revision(fixture.cfg)))

    async def test_complete_rule_both_orders(self):
        for reverse in [False,True]:
            with self.subTest(reverse=reverse):await self.case(reverse,None)

    async def test_unproven_never_releases_the_timer(self):
        for fault in ('other_branch','dynamic','indirect','timer','list','alias','data','unknown','no_target','missing',
                      'blueprint','other_zone','foreign','disabled','no_step','group','template','forward','missing_revision','changed_revision',
                      'mismatched_revision','changed_config','timer_revision'):
            for reverse in [False,True]:
                with self.subTest(fault=fault,reverse=reverse):await self.case(reverse,fault)
