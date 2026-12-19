"""Conservative admission for existing numeric controls, with no template execution."""
from decimal import Decimal, InvalidOperation
import re

HELPER=re.compile(r'(?:input_number|input_boolean)\.[a-z0-9_]{1,128}')
UNIT={'lx':'lx','lux':'lx','%':'%','min':'min'}


def bounded_grid(attrs,state):
    unit=attrs.get('unit_of_measurement')
    if not isinstance(unit,str) or unit.casefold() not in UNIT:return None
    try:
        values=tuple(Decimal(str(x)) for x in (attrs.get('min'),attrs.get('max'),attrs.get('step'),state))
        lo,hi,step,value=values
        if not all(x.is_finite() and abs(x)<=100000 and x.as_tuple().exponent>=-6 for x in values):
            return None
        if not lo<=value<=hi or not 0<step<=hi-lo or (value-lo)%step:return None
    except (InvalidOperation,ValueError,TypeError):
        return None
    return (UNIT[unit.casefold()],*values)


def boolean_grid(state):
    if state not in ('on','off'):return None
    return ('switch',Decimal(0),Decimal(1),Decimal(1),Decimal(int(state=='on')))


def requested_value(grid,value):
    if type(value) not in (int,float):return None
    try:
        candidate=Decimal(str(value))
        _,lo,hi,step,current=grid
        if (not candidate.is_finite() or not lo<=candidate<=hi or candidate.as_tuple().exponent < -6
                or (candidate-lo)%step or candidate==current):return None
        return candidate
    except (InvalidOperation,ValueError,TypeError):
        return None


def reference_kind(doc, helper, unit, sensor_ok):
    """Distinguish a proven numeric comparison from an unsupported mention."""
    if not isinstance(doc,dict) or not HELPER.fullmatch(helper):return None
    if not re.search(r'(?<![a-z0-9_.])'+re.escape(helper)+r'(?![a-z0-9_])',str(doc)):return None
    stack=[(doc,0)]
    proofs=set()
    budget=4096
    while stack:
        node,depth=stack.pop();budget-=1
        if budget<0 or depth>24:return 'unverified'
        if isinstance(node,(list,tuple)):
            if len(node)>512:return 'unverified'
            stack.extend((v,depth+1) for v in node)
        if not isinstance(node,dict):continue
        if len(node)>512:return 'unverified'
        kind=node.get('trigger',node.get('platform'))
        condition=node.get('condition')
        subject=node.get('entity_id')
        if (kind=='numeric_state' or condition=='numeric_state') and helper in (node.get('above'),node.get('below')):
            if (not isinstance(subject,str) or subject==helper or not subject.startswith('sensor.')
                    or not sensor_ok(subject) or 'value_template' in node):
                return 'unverified'
            proofs.add('crossing' if kind=='numeric_state' else 'condition')
        if kind=='state' and subject==helper and unit in ('%','switch'):
            proofs.add('change_trigger')
        if condition=='state' and subject==helper and unit=='switch':
            proofs.add('condition')
        stack.extend((v,depth+1) for v in node.values() if isinstance(v,(dict,list,tuple)))
    return '+'.join(sorted(proofs)) if proofs else 'unverified'
