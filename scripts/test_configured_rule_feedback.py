"""Pure bounded exact literal feedback, existing parser shape unchanged."""
from pathlib import Path
import runpy
m=runpy.run_path(str(Path(__file__).resolve().parents[1]/'custom_components/pilotsuite_single_action/brain_topology.py'))
parse=m['configured_topology'];review=m['configured_feedback_review']
X='switch.fixture';Y='light.other';OUT='light.foreign'
admit=lambda entity:entity in (X,Y)
readable=lambda entity:True

def trigger(entity,state,**extra):return {'trigger':'state','entity_id':entity,'to':state,**extra}
def action(entity,state,**extra):return {'action':entity.split('.')[0]+'.turn_'+state,'target':{'entity_id':entity},**extra}
def facts(triggers,actions,**extra):
    cfg={'triggers':triggers,'actions':actions,**extra}
    projected=parse(cfg,readable,feedback_admit=admit);assert projected is not None
    result=projected.pop('_feedback_facts');assert projected==parse(cfg,readable), 'ordinary topology shape and facts unchanged'
    return result
A='automation.a';B='automation.b';C='automation.c'
# Actual potential alternating configured state commands (not execution).
a=facts([trigger(X,'off',**{'from':'on'})],[action(X,'on')]);b=facts([trigger(X,'on',**{'from':'off'})],[action(X,'off')]);assert not a['incomplete'] and not b['incomplete']
result=review({A:a,B:b});assert not result['incomplete'] and not result['truncated'];assert result['cycles']==[{'opposing_states':True,'edges':[
 {'from_rule':A,'to_rule':B,'entity':X,'to':'on','action_path':'action/0','trigger_index':0},
 {'from_rule':B,'to_rule':A,'entity':X,'to':'off','action_path':'action/0','trigger_index':0}]}],result
# Same-state self relation: syntactic possible link only, no opposing-state claim.
same=review({A:facts([trigger(X,'on')],[action(X,'on')])});assert len(same['cycles'])==1 and not same['cycles'][0]['opposing_states']
# Directed state mismatch and different entity cannot form a cycle.
assert not review({A:facts([trigger(X,'on')],[action(X,'off')])})['cycles']
assert not review({A:facts([trigger(X,'on')],[action(Y,'on')]),B:facts([trigger(X,'off')],[action(Y,'off')])})['cycles']
# Guard/indirect/nested/variable/unsupported/dynamic/foreign remain incomplete.
for row in (trigger(X,'on',attribute='brightness'),trigger(X,'on',**{'from':'on'}),trigger(X,'on',**{'for':'00:00:02'}),trigger(X,'on',not_from='off'),trigger(OUT,'on'),trigger(X,['on']),{'trigger':'state','entity_id':X},{'trigger':'event','event_type':'demo'},trigger(X,'on',enabled=0)):
    invalid=facts([row],[action(X,'on')]);assert invalid['incomplete'] and not invalid['inputs'],row
for row in (action(X,'on',data={'brightness':20}),action(OUT,'on'),action(X,'on',enabled=0),{'action':'switch.toggle','target':{'entity_id':X}},{'action':'switch.turn_on','target':{'area_id':'demo'}},{'action':'light.turn_on','target':{'entity_id':X}},{'choose':[{'conditions':[],'sequence':[action(X,'on')]}]},{'repeat':{'count':2,'sequence':[action(X,'on')]}}):
    invalid=facts([trigger(X,'on')],[row]);assert invalid['incomplete'] and not invalid['outputs'],row
# Explicitly disabled literal does not become an edge; source action index retained.
assert facts([trigger(X,'on',enabled=False),trigger(X,'off')],[action(X,'off',enabled=False),action(X,'on')])=={'inputs':[{'entity':X,'to':'off','index':1}],'outputs':[{'entity':X,'to':'on','path':'action/1'}],'incomplete':False}
assert facts([trigger(X,'on')],[action(X,'on')],conditions=[{'condition':'state','entity_id':'binary_sensor.guard','state':'off'}])['incomplete']
# Bounds never fabricate exhaustive coverage or unbounded graph.
excess=facts([trigger(X,'on')]*9,[action(X,'on')]*9);assert excess['incomplete'] and len(excess['inputs'])==len(excess['outputs'])==8
bounded=review({f'automation.r{i}':excess for i in range(64)});assert bounded['truncated'] and not bounded['cycles']
clipped=review({f'automation.r{i}':facts([trigger(X,'on')],[action(X,'on')]) for i in range(10)});assert clipped['truncated'] and len(clipped['cycles'])<=12
assert review({A:a},scope_incomplete=True)['incomplete']
assert review({})['incomplete']
print('Configured feedback: exact alternating cycle, same-state syntactic self, state mismatch, disabled/foreign/dynamic/indirect unknown, bounded edge/cycle/row coverage; ordinary topology unchanged, no executions')
