"""Conservative read-only evidence for light automation parameter wiring."""
from collections import Counter


def switch_evidence(doc, zone_entities):
    """Find explicit state guards, not names, and never infer their product role.

    Traverse only HA executable sections and recognized nesting. Variables,
    templates and descriptive binding metadata are deliberately not explored.
    """
    budget=2000
    findings=Counter()
    stack=[]
    for new,old in (('triggers','trigger'),('conditions','condition'),('actions','action')):
        keys=doc.keys() & {new,old}
        if len(keys)==1:
            stack.append((doc[next(iter(keys))],new,0))
    while stack:
        node,context,depth=stack.pop()
        budget-=1
        if budget<0 or depth>24:
            return []
        if isinstance(node,list):
            if len(node)>budget:
                return []
            stack.extend((item,context,depth+1) for item in node)
            continue
        if not isinstance(node,dict) or node.get('enabled',True) is not True:
            continue
        if context in ('conditions','triggers'):
            clause='guard' if context=='conditions' else 'trigger'
            spec=node.get('condition') if clause=='guard' else node.get('trigger',node.get('platform'))
            target=node.get('entity_id')
            value=node.get('state' if clause=='guard' else 'to')
            if (spec=='state' and isinstance(target,str) and target.startswith('input_boolean.')
                    and target in zone_entities and value in ('on','off')):
                findings[target,clause,value]+=1
            if clause=='guard' and spec in ('and','or','not') and 'conditions' in node:
                stack.append((node['conditions'],'conditions',depth+1))
        elif context=='actions':
            if 'condition' in node:
                stack.append((node,'conditions',depth+1))
            for key,kind in (('if','conditions'),('then','actions'),('else','actions'),
                             ('sequence','actions'),('parallel','actions'),('default','actions')):
                if key in node:
                    stack.append((node[key],kind,depth+1))
            choices=node.get('choose')
            if isinstance(choices,list):
                if len(choices)>budget:
                    return []
                for item in choices:
                    if isinstance(item,dict):
                        stack.extend([(item.get('conditions'),'conditions',depth+1),
                                      (item.get('sequence'),'actions',depth+1)])
    return [{'helper':helper,'reference':kind,'state':value,'count':count}
            for (helper,kind,value),count in sorted(findings.items())]
