"""Synthetic, read-only afterrun projection on the stock inventory contract."""
from copy import deepcopy
from typing import Any
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock
from pilotsuite.core.organization import ROLES
from pilotsuite.core.zone_light_configuration import project_zone_light_configuration


class AfterrunTest(IsolatedAsyncioTestCase):
    zone: dict[str, Any]
    inventory: dict[str, Any]
    snapshot: dict[str, Any]
    call: dict[str, Any]
    branch: dict[str, Any]
    cfg: Any
    def setUp(self):
        self.anchor = 'binary_sensor.entry'
        self.timer = 'timer.entry'
        self.rule = 'automation.entry'
        self.zone = dict(anchor_id=self.anchor, native_anchor_valid=True, status='bound', zone_id='z',
                         area_labels=[dict(label_id='zone', status='confirmed')], unconfirmed_saved_references=0,
                         edges=[dict(kind='organization_role', role=ROLES[role][0], target=eid) for role, eid in
                                [('presence_output', self.anchor), ('presence_automations', self.rule), ('presence_timer', self.timer)]])
        self.zone['physical_inventory'] = dict(status='current', entities=[dict(id=self.timer, relations=[dict(kind='native_membership')])])
        self.inventory = dict(items=[self.zone], observed_at='2026-01-01T12:00:00+00:00', native_objects=[
            dict(entity_id=eid, status='member', disabled=False, zone_links=[dict(kind='native_membership', anchor_id=self.anchor)])
            for eid in (self.rule,)])
        self.snapshot = dict(entities=[dict(entity_id=eid) for eid in (self.timer, self.rule)], states=[
            dict(entity_id=self.timer, state='active', attributes={'finishes_at':'2026-01-01T12:00:47+00:00','duration':'00:12:34'}),
            dict(entity_id=self.rule, state='on')])
        self.call = dict(action='timer.start', target={'entity_id':self.timer}, data={'duration':{'minutes':7}})
        self.branch = dict(conditions=[{'condition':'state','entity_id':self.anchor,'state':'off'}], sequence=[self.call])
        self.cfg = dict(triggers=[{'trigger':'state','entity_id':self.anchor,'to':'off'}], actions=[{'choose':[self.branch]}])

    async def projection(self):
        reader = AsyncMock(return_value=self.cfg)
        await project_zone_light_configuration(self.inventory, self.snapshot, reader)
        self.assertLessEqual(reader.await_count, 1)
        return self.zone['light_configuration'].get('afterrun', {})

    async def test_fixed_and_remaining_are_independent(self):
        for value in (7, 11):
            self.call['data']['duration']['minutes'] = value
            for state, end, expected in [('active',47,47),('active',19,19),('idle',19,None)]:
                self.snapshot['states'][0].update(state=state, attributes={'finishes_at':f'2026-01-01T12:00:{end}+00:00'})
                result = await self.projection()
                self.assertEqual(result.get('setting'), dict(value=value, unit='min', automation=self.rule,
                                 branch='actions[0].choose[0].sequence[0]'))
                self.assertEqual(result['timer'], self.timer)
                self.assertEqual(result['state'], state)
                self.assertEqual(result.get('remaining_seconds'), expected)

    async def test_no_guessing_or_foreign_data(self):
        for fault in ('ambiguous','foreign','multiple','dynamic','missing','timer_lost','second_rule','disabled','shared',
                      'unconfirmed','wrong_anchor','multitarget','implicit','no_definition','no_timer_state','mixed','other_service'):
            with self.subTest(fault=fault):
                self.setUp()
                if fault=='ambiguous': self.zone['status']='ambiguous'
                if fault=='foreign': self.call['target']['entity_id']='timer.foreign'
                if fault=='multiple': self.cfg['actions'][0]['choose'].append(deepcopy(self.branch))
                if fault=='dynamic': self.call['data']['duration']={'minutes':"{{ states('input_number.secret') }}"}
                if fault=='missing': self.call['data']={}
                if fault=='timer_lost': self.zone['edges'].pop()
                if fault=='second_rule': self.zone['edges'].append(dict(self.zone['edges'][1],target='automation.other'))
                if fault=='disabled': self.snapshot['states'][1]['state']='off'
                if fault=='shared': self.inventory['items'].append(dict(self.zone, anchor_id='binary_sensor.other'))
                if fault=='unconfirmed': self.zone['unconfirmed_saved_references']=1
                if fault=='wrong_anchor': self.branch['conditions'][0]['entity_id']='binary_sensor.other'
                if fault=='multitarget': self.call['target']['area_id']='foreign'
                if fault=='implicit': self.call['data']['entity_id']='timer.foreign'
                if fault=='no_definition': self.cfg=None
                if fault=='no_timer_state': self.snapshot['states'].pop(0)
                if fault=='mixed': self.call['data']['duration']['seconds']=1
                if fault=='other_service': self.call['service']='timer.cancel'
                result=await self.projection()
                self.assertNotIn('setting',result)
                self.assertNotRegex(str(result),r'foreign|secret|\{\{|00:12:34')
                if fault in ('timer_lost','ambiguous','shared','unconfirmed','no_timer_state'):
                    self.assertFalse(result)

    async def test_second_direct_rule_for_same_timer_never_selects_the_first(self):
        other = 'automation.rival'
        self.inventory['native_objects'].append(dict(self.inventory['native_objects'][0], entity_id=other))
        self.snapshot['entities'].append(dict(entity_id=other))
        self.snapshot['states'].append(dict(entity_id=other, state='on'))
        rival = deepcopy(self.cfg)
        rival['actions'][0]['choose'][0]['sequence'][0]['data']['duration']['minutes'] = 99
        reader = AsyncMock(side_effect=lambda eid: rival if eid == other else self.cfg)
        await project_zone_light_configuration(self.inventory, self.snapshot, reader)
        self.assertNotIn('setting', self.zone['light_configuration'].get('afterrun', {}))
