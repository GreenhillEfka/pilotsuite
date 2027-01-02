"""Synthetic, revision-bound Music input/afterrun projection. No HA requests."""
import unittest
from copy import deepcopy
import ha_gateway as g

P,B,H,T,R,C='binary_sensor.p','input_boolean.gate','input_number.duration','timer.delay','timer.reentry','script.controller'
LOCAL={P,B,H,T,R,'input_number.reentry','switch.participation','media_player.player'}

def selected(id):return dict(condition='trigger',id=id)
def absent():return dict(condition='state',entity_id=P,state='off')
def off():return dict(action=C,data=dict(raum='fixture',aktion='aus'))
def start(timer=T,helper=H):
    return dict(action='timer.start',target={'entity_id':timer},data={'duration':"{{ states('"+helper+"') | int(15) }}"})

def config(native=True):
    finished=dict(trigger='timer.finished',target={'entity_id':T},id='f') if native else dict(trigger='event',event_type='timer.finished',event_data={'entity_id':T},id='f')
    return dict(id='fixture',mode='parallel',triggers=[
        dict(trigger='state',entity_id=P,to='on',id='a'),
        dict(trigger='state',entity_id=P,to='off',id='b'),
        dict(trigger='state',entity_id=H,id='c'),finished],actions=[
        {'variables':{'test':'opaque'}}, {'condition':'template','value_template':'{{ true }}'},
        {'choose':[
            {'conditions':[selected('a'),dict(condition='state',entity_id=B,state='on'),dict(condition='state',entity_id='media_player.player',state='idle')],
             'sequence':[dict(action=C,data=dict(raum='fixture',aktion='ein',automatik_prasenz=P,automatik_freigabe=B))]},
            {'conditions':[selected(['b','c']),absent()], 'sequence':[{'choose':[{
                'conditions':[dict(condition='numeric_state',entity_id=H,below=1)],
                'sequence':[dict(action='timer.cancel',target={'entity_id':T}),
                            {'if':[dict(condition='state',entity_id='switch.participation',state='on')],'then':[off()]},
                            # This second timer is not departure delay.
                            start(R,'input_number.reentry')]}],
                'default':[{'condition':'template','value_template':'{{ true }}'},start()]}]},
            {'conditions':[selected('f'),absent()], 'sequence':[off()]}
        ]}])


def project(c,qualified=LOCAL):return g.configured_flow(c,LOCAL,controller_scope=({C},qualified))

class SoundCloud(unittest.TestCase):
    def test_explicit_zero_branch_and_relative_timer_pair_not_player(self):
        for native in (True,False):
            c=config(native)
            before=deepcopy(c)
            result=project(c)
            self.assertEqual(c,before)
            self.assertEqual(result['soundcloud_afterrun'],dict(presence=P,gate=B,timer=T,helper=H,fallback_seconds=15))
            self.assertTrue(result['partial'])
            self.assertNotIn(C,str(result))
            self.assertNotIn('media_player.player',str(result['soundcloud_afterrun']))
            self.assertNotIn('input_number.reentry',str(result['soundcloud_afterrun']))

    def test_only_unique_typed_local_and_same_branch(self):
        def alter(change):
            c=config();outer=c['actions'][-1]['choose'];choice=outer[1]['sequence'][0]
            change(c,outer,choice)
            return c
        cases=[
            lambda c,o,x: x['choose'][0]['conditions'][0].update(entity_id='input_number.reentry'),
            lambda c,o,x: x['choose'][0]['conditions'][0].update(below=0),
            lambda c,o,x: x['choose'][0]['conditions'][0].update(enabled=False),
            lambda c,o,x: x['default'][-1]['data'].update(duration="{{ states('input_number.duration') | int(15) * 60 }}"),
            lambda c,o,x: x['default'][-1]['target'].update(area_id='fixture'),
            lambda c,o,x: o[2]['sequence'][0]['data'].update(raum='other'),
            lambda c,o,x: o[1]['conditions'][0].update(id='a'),
            lambda c,o,x: o[1]['conditions'][0].update(id=['b','f']),
            lambda c,o,x: o[2]['conditions'][0].update(id='b'),
            lambda c,o,x: o[2]['conditions'].pop(),
            lambda c,o,x: x['choose'][0]['sequence'].append(start()),
            lambda c,o,x: o[1]['sequence'].append(deepcopy(x)),
            lambda c,o,x: c['triggers'][-1]['target'].update(entity_id=R),
            lambda c,o,x: c['triggers'][-1]['target'].update(area_id='fixture'),
            lambda c,o,x: c['triggers'][1].update(to='on'),
            lambda c,o,x: c['triggers'].append(deepcopy(c['triggers'][1])),
            lambda c,o,x: x['default'].append(start(R,'input_number.reentry')),
            lambda c,o,x: x['choose'][0]['sequence'].pop(1),
        ]
        for i,change in enumerate(cases):
            with self.subTest(case=i):self.assertNotIn('soundcloud_afterrun',project(alter(change)))
        for missing in (P,B,H,T):
            with self.subTest(missing=missing):self.assertNotIn('soundcloud_afterrun',project(config(),LOCAL-{missing}))

    def test_step_budget_and_role_inventory(self):
        c=config();c['actions']=[{'action':'timer.cancel','target':{'entity_id':R}}]*192+c['actions']
        self.assertNotIn('soundcloud_afterrun',project(c))
        rows=[dict(entity_id=e,id='a'*32,labels=['room'],device_id=None,platform=e.partition('.')[0]) for e in [H,T]]
        _,roles=g._controller_inventory({'labels':[],'entities':[]},{'entities':rows})
        self.assertEqual(set(roles),{H,T})
        rows[1]['platform']='different'
        _,roles=g._controller_inventory({'labels':[],'entities':[]},{'entities':rows})
        self.assertEqual(set(roles),{H})
