"""Conservative source classification; no inference from names or template evaluation."""
from math import isfinite
import re

HELPER = re.compile(r'input_number\.[a-z0-9_]{1,128}')


def threshold_sources(doc, zone_entities):
    """Report top-level numeric-state bounds from a trusted native definition.

    A reference is not proof of write permission, a comparison unit, or a
    particular helper's physical effect. Other rule forms are not resolved here.
    """
    rows = []
    for section, old, kind in (('triggers','trigger','trigger'),('conditions','condition','condition')):
        if section in doc and old in doc:
            continue
        steps = doc.get(section,doc.get(old))
        if not isinstance(steps,list) or len(steps)>500:
            continue
        for index,step in enumerate(steps):
            if not isinstance(step,dict):
                continue
            types=(['trigger','platform'] if kind=='trigger' else ['condition'])
            specified=[step[key] for key in types if key in step]
            if specified!=['numeric_state']:
                continue
            measured=step.get('entity_id')
            measured=[measured] if type(measured) is str else measured
            local=(type(measured) is list and 1<=len(measured)<=64 and all(
                type(entity) is str and entity in zone_entities for entity in measured))
            for key in ('above','below'):
                if key not in step:
                    continue
                value=step[key]
                row={'section':section,'index':index,'bound':key,'source':'unconfirmed'}
                if local and type(value) is str and HELPER.fullmatch(value) and value in zone_entities:
                    row.update(source='existing_helper',helper=value)
                elif local and type(value) in (int,float) and -1e12<=value<=1e12 and isfinite(value):
                    row.update(source='literal',value=value)
                rows.append(row)
    return rows
