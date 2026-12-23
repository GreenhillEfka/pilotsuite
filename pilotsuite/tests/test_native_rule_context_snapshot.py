"""Exercise the actual shared projection and narrow context snapshot.

The loaded-automation and native registry boundary is separately exercised by
the pinned disposable Core fixture; this file is not Core evidence.
"""
import ast
import copy
from math import isfinite
from pathlib import Path
import re
from types import SimpleNamespace as N
import unittest

NATIVE=Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action/native.py'


class RuleContextSnapshotTests(unittest.TestCase):
    def setUp(self):
        self.anchor='binary_sensor.anchor'
        self.rule='automation.selected'
        self.rows={}
        self.states={}
        self.members=[]
        self.denied=set()
        self.owner={}
        self.revisions={}
        self.selected=N(anchor=self.anchor,rule=self.rule,native_rule_id='unique',inputs=frozenset({self.anchor}))
        self.registry=N(entities=self.rows,async_get=self.rows.get)
        self.rows[self.rule]=N(id='rule-registry')
        self.states[self.rule]=N(state='on',attributes={'id':'unique'},name='Private rule name')
        for kind,name,value in (('minutes','minutes',10),('lux','lux',25),('percent','percent',40),('minutes','foreign',12)):
            entity='input_number.'+name
            self.rows[entity]=N(id=entity)
            self.members.append({'entity':entity})
            self.states[entity]=N(kind=kind,state=str(value),attributes={},name='private '+name)
            self.owner[entity]='automation.foreign' if name=='foreign' else self.rule
            self.revisions[entity]='a'*64
        self.listing={'presence':'on','visual_id':'registry:anchor','members':self.members}
        self.user=N(permissions=N(check_entity=lambda entity,policy:entity not in self.denied))
        self.hass=N(states=self.states)
        tree=ast.parse(NATIVE.read_text())
        names={'workspace_rule_parameters','native_rule_context_snapshot'}
        nodes=[copy.deepcopy(node) for node in tree.body if isinstance(node,ast.FunctionDef) and node.name in names]
        assert len(nodes)==2
        ns={'er':N(async_get=lambda _:self.registry),'workspace_listing':lambda *args:self.listing,
            'native_brain_trace_bindings':lambda *args:{self.rule:self.selected} if self.rule not in self.denied else {},
            'current':lambda hass,anchor,entity:(N(member_id=entity,revision=self.revisions[entity]),self.states[entity]),
            'limits':lambda state:[5,30,1] if state.kind=='minutes' else None,
            'lux_limits':lambda state:[0,200,1] if state.kind=='lux' else None,
            'percent_limits':lambda state:[0,100,5] if state.kind=='percent' else None,
            'linked_rule':lambda hass,user,binding:self.owner[binding.member_id],
            'linked_lux_rule':lambda hass,user,binding:(self.owner[binding.member_id],'sensor.lux'),
            'linked_percent_rule':lambda hass,user,binding: {'owner':self.owner[binding.member_id]},
            'project_lux_condition':lambda evidence,helper,attrs,observed,binding_revision:{'kind':'lux_condition',
                'lx':int(observed),'unit':'lx','condition_scope':'global','condition_sensor':'sensor.lux','condition_index':0,
                'condition_bound':'below','config_revision':'b'*64,'binding_revision':binding_revision},
            'project_percent_trigger':lambda evidence,helper,attrs,observed,binding_revision:{'kind':'percent_trigger',
                'percent':int(observed),'unit':'%','config_revision':'c'*64,'binding_revision':binding_revision},
            're':re,'isfinite':isfinite,'POLICY_READ':'read'}
        exec(compile(ast.Module(body=nodes,type_ignores=[]),str(NATIVE),'exec'),ns);self.ns=ns

    def snapshot(self):
        return self.ns['native_rule_context_snapshot'](self.hass,self.user,self.anchor,self.rule)

    def test_exact_projection_no_raw_revisions_or_unreviewed_foreign_helpers(self):
        facts,revision=self.snapshot()
        self.assertEqual(facts['status'],'configured');self.assertEqual(facts['coverage'],'reviewed_parameters_only')
        self.assertEqual([(row['helper'],row['kind'],row['value'],row['unit']) for row in facts['parameters']],[
            ('input_number.lux','lux_condition',25,'lx'),('input_number.minutes','afterrun_minutes',10,'min'),
            ('input_number.percent','percent_trigger',40,'%')])
        self.assertEqual(facts['parameters'][0]['condition_bound'],'below')
        self.assertEqual(facts['parameters'][2]['role'],'state_trigger')
        for excluded in ('registry','revision','raw_config','foreign','Private','private','context'):
            self.assertNotIn(excluded,str(facts))
        self.revisions['input_number.lux']='d'*64
        self.assertNotEqual(self.snapshot()[1],revision)

    def test_deny_rule_scope_or_unknown_and_malformed_revisions(self):
        self.denied.add(self.rule);self.assertIsNone(self.snapshot());self.denied.clear()
        self.revisions['input_number.lux']='not-a-proof';self.assertIsNone(self.snapshot())
        self.revisions['input_number.lux']='a'*64
        self.members.append({'entity':'input_number.minutes'});self.assertIsNone(self.snapshot());self.members.pop()
        self.denied.update(('input_number.lux','input_number.minutes','input_number.percent'))
        self.assertIsNone(self.snapshot())
        self.denied.clear();self.states[self.rule].state='off';self.assertIsNone(self.snapshot())
