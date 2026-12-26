"""Read-only projection of explicit local Habitus dashboard navigation."""
import re

PATH=re.compile(r'[a-z0-9][a-z0-9_-]{0,95}')
ENTITY=re.compile(r'(sensor|binary_sensor|climate|light|switch|scene|script|vacuum)\.[a-z0-9_]{1,128}')
HELPER_REF=re.compile(r'(input_number|input_boolean)\.[a-z0-9_]{1,128}')


async def structured_dashboard(dashboard, user):
    """Read parsed Lovelace configuration; async_json returns a wire fragment."""
    def readable():
        options=getattr(dashboard,'config',None) or {}
        return user is not None and (not options.get('require_admin') or user.is_admin)
    if not dashboard or not readable():return None
    try:
        config=await dashboard.async_load(False)
    except Exception:
        return None
    return config if type(config) is dict and readable() else None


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
            targets=sorted({value for key,value in _walk(child) if key in ('entity','entities','entity_id')
                            and (ENTITY.fullmatch(value) or HELPER_REF.fullmatch(value))})
            if len(targets)>256:return []
            title=child.get('title')
            output.append({'path':path,'name':title[:120] if type(title) is str else path,'references':targets})
        return output
    except ValueError:
        return []


def zone_summary_refs(config,anchor_path,*,confirmed=False):
    """Existing conventional summary entities on the exact Habitus zone view."""
    if type(anchor_path) is not str or not PATH.fullmatch(anchor_path):return None if confirmed else frozenset()
    views=config.get('views') if type(config) is dict else None
    if type(views) is not list or len(views)>256:return None if confirmed else frozenset()
    found=[view for view in views if type(view) is dict and view.get('path')==anchor_path]
    if len(found)!=1:return None if confirmed and len(found)>1 else frozenset()
    names={f'sensor.{anchor_path}_{suffix}' for suffix in
           ('temperatur','luftfeuchtigkeit','raumausleuchtung','helligkeit','beleuchtungsstarke')}
    try:
        return frozenset(value for key,value in _walk(found[0])
                         if key in ('entity','entities','entity_id') and value in names)
    except ValueError:
        return None if confirmed else frozenset()


def existing_scene_calls(config,dashboard_path,anchor_path, *, actor=None):
    """Project literal scene calls from visible views and unconditional cards."""
    if not all(type(key) is str and PATH.fullmatch(key) for key in (dashboard_path,anchor_path)):
        return []
    views=config.get('views') if type(config) is dict else None
    if type(views) is not list or len(views)>256:return []
    paths={anchor_path,f'{anchor_path}-config'} | {row['path'] for row in subrooms(config,dashboard_path,anchor_path)}
    found={}
    for view in views:
        key=view.get('path') if type(view) is dict else None
        if type(key) is not str or key not in paths:continue
        if key in found:return []
        found[key]=view
    if anchor_path not in found or not _zone_end_visible(found[anchor_path],actor):return []
    calls=set()
    for path,view in found.items():
        if not _zone_end_visible(view,actor):continue
        stack=[view]; budget=10000
        while stack:
            node=stack.pop();budget-=1
            if budget<0:return []
            if type(node) is dict:
                # Conditions need the original Home Assistant view to be evaluated.
                # This static projection must not treat a conditional control as always visible.
                if (node.get('type')=='conditional' or node.get('visibility') not in (None,[])
                        or node.get('conditions') not in (None,[])
                        or node is not view and not _zone_end_visible(node,actor)):
                    continue
                tap=node.get('tap_action')
                if type(tap) is dict and tap.get('action')=='perform-action' and tap.get('perform_action')=='scene.turn_on':
                    # Preserve only a single literal target; ignore additional scene arguments.
                    target=tap.get('target',tap.get('data',{}))
                    if (type(target) is dict and target.keys()=={'entity_id'} and not ('target' in tap and 'data' in tap)
                            and type(entity:=target['entity_id']) is str and entity.startswith('scene.') and ENTITY.fullmatch(entity)):
                        # Keep the canonical accent shortcut out of the generic scene list;
                        # its exact card and any prerequisites belong to zone_buttons.
                        if entity in {f"scene.{scope.replace('-','_')}_akzentlicht" for scope in (anchor_path,path)}:continue
                        calls.add((path,entity))
                        if len(calls)>64:return []
                stack.extend(node[field] for field in ('cards','sections','card','elements','chips') if field in node)
            elif type(node) is list:stack.extend(node)
    return sorted(calls)


def _zone_end_visible(view,actor):
    visible=view.get('visible')
    return visible is None or (type(visible) is list and any(
        type(item) is dict and item.get('user')==actor for item in visible))


def existing_numeric_settings(config,anchor_path,actor, *, include_switches=False):
    """Literal controls on the visible zone or an explicitly owned subview."""
    if type(anchor_path) is not str or not PATH.fullmatch(anchor_path):return ()
    views=config.get('views') if type(config) is dict else None
    if type(views) is not list or len(views)>256:return ()
    roots=[v for v in views if type(v) is dict and v.get('path')==anchor_path]
    if len(roots)!=1 or not _zone_end_visible(roots[0],actor):return ()
    back=f'/habitus-zonen/{anchor_path}'
    allowed=[v for v in views if type(v) is dict and (v is roots[0] or (
        v.get('subview') is True and v.get('back_path')==back and _zone_end_visible(v,actor)))]
    if not all(type(v.get('path')) is str and PATH.fullmatch(v['path']) and
               sum(type(other) is dict and other.get('path')==v['path'] for other in views)==1 for v in allowed):
        return ()
    out=set()
    def store(entity):
        domains=('input_number.','input_boolean.') if include_switches else ('input_number.',)
        if type(entity) is str and entity.startswith(domains) and HELPER_REF.fullmatch(entity):out.add(entity)
    for view in allowed:
        stack=[view]; budget=10000
        while stack:
            node=stack.pop();budget-=1
            if budget<0:return ()
            if type(node) is dict:
                card=node.get('type')
                if type(card) is str and card in ('tile','entity'):store(node.get('entity'))
                if card=='entities' and type(entities:=node.get('entities')) is list:
                    for row in entities:
                        store(row.get('entity') if type(row) is dict and not row.get('type') else row)
                # Read only actual card containers, not markdown, dynamic queries or actions.
                for field in ('sections','cards','card'):
                    if field in node:stack.append(node[field])
            elif type(node) is list:stack.extend(node)
            if len(out)>128:return ()
    return tuple(sorted(out))


def _linked_action_rooms(config,anchor_path,actor,parent,index):
    """Only unconditional exact links to visible, explicitly owned real subrooms."""
    candidates={r['path'] for r in subrooms(config,'habitus-zonen',anchor_path)}
    if not candidates:return set()
    prefix='/habitus-zonen/'
    back=prefix+anchor_path
    stack=[parent];budget=10000;linked=set()
    while stack:
        node=stack.pop();budget-=1
        if budget<0:return set()
        if type(node) is list:stack.extend(node);continue
        if type(node) is not dict:continue
        if (node.get('type')=='conditional' or 'visibility' in node or 'conditions' in node
                or node is not parent and 'visible' in node):continue
        tap=node.get('tap_action')
        if type(tap) is dict and tap.get('action')=='navigate':
            target=tap.get('navigation_path')
            if type(target) is str and target.startswith(prefix) and (path:=target[len(prefix):]) in candidates:
                view=index[path]
                if (view.get('subview') is True and view.get('back_path')==back
                        and _zone_end_visible(view,actor)):
                    linked.add(path)
        stack.extend(node[field] for field in ('cards','sections','card','elements','chips') if field in node)
    return linked


ZONE_DASHBOARD_ACTIONS={
    'start':('zone ein','script.habitus_zone_einschalten','zone'),
    'lights_off':('alle lichter aus','script.habitus_alle_lichter_aus','scope'),
    'restore_light':('vorheriges licht wiederherstellen','script.terrasse_lichtstimmung_beenden',None),
}


def dashboard_zone_actions(config,anchor_path,actor, *, room=None):
    """Literal, known actions from native zone cards; never execute card content."""
    if type(anchor_path) is not str or not PATH.fullmatch(anchor_path):return {}
    views=config.get('views') if type(config) is dict else None
    if type(views) is not list or len(views)>256:return {}
    index={}
    for view in views:
        if type(view) is not dict or type(path:=view.get('path')) is not str:continue
        if path in index:return {}
        index[path]=view
    parent=index.get(anchor_path)
    if not parent or not _zone_end_visible(parent,actor):return {}
    back=f'/habitus-zonen/{anchor_path}'
    allowed=[parent]+[v for v in index.values() if v is not parent and v.get('subview') is True and
        v.get('back_path')==back and _zone_end_visible(v,actor)]
    children=_linked_action_rooms(config,anchor_path,actor,parent,index)
    if room is not None:
        if room not in children:return {}
        allowed=[index[room]]
    found={};invalid=set()
    def exact(kind,value):
        if kind in found and found[kind]!=value:invalid.add(kind)
        found[kind]=value

    for view in allowed:
        stack=[view];budget=10000
        while stack:
            node=stack.pop();budget-=1
            if budget<0:return {}
            if type(node) is list:stack.extend(node);continue
            if type(node) is not dict:continue
            if (node.get('type')=='conditional' or 'visibility' in node or 'conditions' in node
                    or node is not view and 'visible' in node):continue
            names={' '.join(word.casefold().split()) for field in ('name','label','primary','content')
                   if type(word:=node.get(field)) is str}
            tap=node.get('tap_action')
            if room is None and type(tap) is dict:
                for kind,(caption,service,selector) in ZONE_DASHBOARD_ACTIONS.items():
                    if caption not in names:continue
                    if selector is None and anchor_path!='terrassenbereich':continue
                    expected={selector:anchor_path} if selector else {}
                    # A different literal room selector is not a request for the entire zone.
                    if selector and type(tap.get('data')) is dict and tap['data'].get(selector)!=anchor_path:continue
                    if (tap.get('action')!='perform-action' or tap.get('perform_action')!=service
                            or tap.get('data',{})!=expected or set(tap)-{'action','perform_action','data','confirmation'}):
                        invalid.add(kind);continue
                    found[kind]=(service,expected)
            kind=node.get('type')
            media=node.get('entity')
            if (room is None and kind in ('tile','custom:mushroom-template-card','template') and type(media) is str
                    and re.fullmatch(r'switch\.sound_cloud_[a-z0-9_]{1,100}',media)
                    and (tap=={'action':'toggle'} or (kind=='tile' and tap is None))):
                exact('soundcloud',(media,{}))
            if ((room is not None or view is parent)
                    and 'akzentlicht ein' in names and type(tap) is dict and tap.get('action')=='perform-action'):
                target_scope=(room or anchor_path).replace('-','_')
                scene=f"scene.{target_scope}_akzentlicht"
                script=f"script.habitus_{target_scope}_akzentlicht_start"
                service=tap.get('perform_action')
                if (service=='scene.turn_on' and tap.get('target')=={'entity_id':scene}
                        and not set(tap)-{'action','perform_action','target','confirmation'}):
                    exact('accent',(scene,{}))
                elif service==script and not set(tap)-{'action','perform_action','confirmation'}:
                    exact('accent',(script,{}))
                else:invalid.add('accent')
            stack.extend(node[field] for field in ('cards','sections','card','elements','chips') if field in node)
    return {kind:action for kind,action in found.items() if kind not in invalid}


def existing_zone_end(config,anchor_path,actor):
    """Use the exact zone view or its explicitly owned Lovelace subview.

    Lovelace's literal back_path is the ownership link. Do not infer config
    paths from names, suffixes, fragments, or links that merely lead there.
    """
    if type(anchor_path) is not str or not PATH.fullmatch(anchor_path):return None
    views=config.get('views') if type(config) is dict else None
    if type(views) is not list or len(views)>256:return None
    roots=[v for v in views if type(v) is dict and v.get('path')==anchor_path]
    if len(roots)!=1 or not _zone_end_visible(roots[0],actor):return None
    options=[]
    parent=f'/habitus-zonen/{anchor_path}'
    for view in views:
        if type(view) is not dict:continue
        if view is not roots[0]:
            path=view.get('path')
            if (view.get('subview') is not True or view.get('back_path')!=parent
                    or type(path) is not str or not PATH.fullmatch(path)):
                continue
            if sum(type(row) is dict and row.get('path')==path for row in views)!=1:return None
        actions=_zone_end_actions(view)
        if actions is None:return None
        if actions:
            options.append((view,actions))
            if len(options)>1:return None
    if len(options)!=1:return None
    view,actions=options[0]
    return next(iter(actions)) if len(actions)==1 and _zone_end_visible(view,actor) else None


def _zone_end_actions(view):
    stack=[(view,0)];candidates=set();budget=10000
    while stack:
        node,depth=stack.pop()
        budget-=1
        if budget<0 or depth>32:return None
        if type(node) is list:
            if len(node)>512:return None
            stack.extend((v,depth+1) for v in node)
        if type(node) is not dict:continue
        if len(node)>512:return None
        if ('visibility' in node or 'conditions' in node or node.get('type')=='conditional'
                or (node is not view and 'visible' in node)):
            continue
        captions=[node.get(k) for k in ('name','label','primary')]
        if any(type(s) is str and ' '.join(s.casefold().split())=='zone beenden' for s in captions):
            tap=node.get('tap_action')
            if type(tap) is not dict:return None
            mode=tap.get('action')
            if mode not in ('perform-action','call-service'):return None
            key='perform_action' if mode=='perform-action' else 'service'
            command=tap.get(key)
            if set(tap)-{'action',key,'target','data','service_data','confirmation'}:
                return None
            arguments=[tap[k] for k in ('target','data','service_data') if k in tap and tap[k]!={}]
            if type(command) is not str or not command.startswith('script.'):return None
            if command=='script.turn_on':
                if len(arguments)!=1 or type(args:=arguments[0]) is not dict or set(args)!={'entity_id'}:
                    return None
                entity=args['entity_id']
            else:
                if arguments:return None
                entity=command
            if (type(entity) is not str or not ENTITY.fullmatch(entity) or not entity.startswith('script.')
                    or entity in ('script.turn_on','script.turn_off','script.reload','script.toggle')):
                return None
            candidates.add(entity)
        # Recurse only into known card layout containers, never service data or templates.
        stack.extend((node[k],depth+1) for k in ('cards','sections','card','elements') if k in node)
    return candidates
