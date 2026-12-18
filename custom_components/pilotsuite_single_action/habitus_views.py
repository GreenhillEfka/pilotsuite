"""Read-only projection of explicit local Habitus dashboard navigation."""
import re

PATH=re.compile(r'[a-z0-9][a-z0-9_-]{0,95}')
ENTITY=re.compile(r'(sensor|binary_sensor|climate|light|switch|scene|script|vacuum)\.[a-z0-9_]{1,128}')


def _walk(root):
    stack=[('',root,0)]
    visited=0
    while stack:
        key,row,level=stack.pop()
        visited+=1
        if visited>10000 or level>32:
            raise ValueError('dashboard inventory exceeded')
        if type(row) is dict:
            if len(row)>512:raise ValueError('too many card fields')
            stack.extend((k,v,level+1) for k,v in row.items())
        elif type(row) is list:
            if len(row)>512:raise ValueError('too many cards')
            stack.extend((key,v,level+1) for v in row)
        elif type(row) is str:
            yield key,row


def subrooms(config, dashboard_path, anchor_path):
    """Use only parent navigation to exact existing local subviews.

    A reference lists an entity, never confers read or control. Callers must
    intersect it with native zone proof and permissions for the requesting user.
    """
    if not all(type(key) is str and PATH.fullmatch(key) for key in (dashboard_path,anchor_path)):
        return []
    views=config.get('views') if type(config) is dict else None
    if type(views) is not list or len(views)>256:return []
    indexed={}
    for view in views:
        if type(view) is not dict or type(path:=view.get('path')) is not str:continue
        if path in indexed:return []
        indexed[path]=view
    parent=indexed.get(anchor_path)
    if not parent:return []
    prefix=f'/{dashboard_path}/'
    try:
        children=sorted({value[len(prefix):] for key,value in _walk(parent)
                        if key=='navigation_path' and value.startswith(prefix+anchor_path+'-')
                        and PATH.fullmatch(value[len(prefix):])
                        and value[len(prefix):] in indexed})
        if len(children)>32:return []
        output=[]
        for path in children:
            child=indexed[path]
            if path.endswith(('-geraete','-config','-diagnose','-dokumentation','-optionen','-auswertung-detail')):
                continue
            targets=sorted({value for key,value in _walk(child)
                            if key in ('entity','entities','entity_id') and ENTITY.fullmatch(value)})
            if len(targets)>256:return []
            title=child.get('title')
            output.append({'path':path,'name':title[:120] if type(title) is str else path,'references':targets})
        return output
    except ValueError:
        return []


def zone_summary_refs(config,anchor_path):
    """Existing conventional summary entities on the exact Habitus zone view."""
    if type(anchor_path) is not str or not PATH.fullmatch(anchor_path):return frozenset()
    views=config.get('views') if type(config) is dict else None
    if type(views) is not list or len(views)>256:return frozenset()
    found=[view for view in views if type(view) is dict and view.get('path')==anchor_path]
    if len(found)!=1:return frozenset()
    names={f'sensor.{anchor_path}_{suffix}' for suffix in
           ('temperatur','luftfeuchtigkeit','raumausleuchtung','helligkeit','beleuchtungsstarke')}
    try:
        return frozenset(value for key,value in _walk(found[0])
                         if key in ('entity','entities','entity_id') and value in names)
    except ValueError:
        return frozenset()
