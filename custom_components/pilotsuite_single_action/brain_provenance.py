"""Small, read-only projection of an exact Core automation run.

Callers must resolve current native membership, never build it from browser input.
No raw history, config, trace IDs or trigger contextual metadata are returned.
"""
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timezone
from hashlib import sha256
from hmac import new as hmac_new
import json
from math import isfinite
import re


@dataclass(frozen=True)
class BrainBinding:
    anchor: str
    rule: str
    native_rule_id: str
    inputs: frozenset[str]


@dataclass(frozen=True)
class HistoricalPinBasis:
    """Private request-local current loaded revision and object identities."""
    rule: str
    revision: str
    token: str
    owner_row: object
    rule_row: object
    runtime: object


class HistoricalWatchLeases:
    """One short notification-only lease per exact connection, no proof storage."""
    def __init__(self, clock, schedule, *, cap=16):
        self.clock,self.schedule,self.cap=clock,schedule,cap
        self.active={}

    @staticmethod
    def valid_key(anchor,rule,nonce):
        return all(type(value) is str and re.fullmatch(pattern,value) is not None for value,pattern in (
            (anchor,r'binary_sensor\.[a-z0-9_]{1,128}'),(rule,r'automation\.[a-z0-9_]{1,128}'),(nonce,r'[a-f0-9]{32}')))

    def open(self, connection, subscription, anchor, rule, nonce, authority, observe, notify):
        if (not self.valid_key(anchor,rule,nonce) or type(subscription) is not int or subscription<=0
                or id(connection) in self.active or len(self.active)>=self.cap
                or subscription in connection.subscriptions):return False
        key=id(connection);removers=[];live=True
        deadline=self.clock()+15
        def allowed():
            try:return live and self.clock()<deadline and authority() is True
            except Exception:return False
        if not allowed():return False
        def finish(*,message=False,owned_slot=True):
            nonlocal live
            if not live:return
            live=False
            if self.active.get(key) is lease:self.active.pop(key,None)
            if owned_slot and connection.subscriptions.get(subscription) is closed:
                connection.subscriptions.pop(subscription,None)
            # Latch first, then a single fixed notification and cleanup.
            if message:
                try:notify(subscription,{'invalidated':True})
                except Exception:pass
            for remove in removers:
                try:remove()
                except Exception:pass
            removers.clear()
        def closed():finish(owned_slot=False) # Core owns deletion/pop on close/unsubscribe.
        def invalidate(*_):finish(message=True)
        lease=(connection,anchor,rule,nonce,allowed,invalidate)
        connection.subscriptions[subscription]=closed;self.active[key]=lease
        try:
            # Each observe() registration yields one cancellation callback;
            # if a later registration fails the earlier ones are released.
            for remove in observe(invalidate):
                if not live:
                    remove();return False
                removers.append(remove)
            removers.append(self.schedule(15,invalidate))
            if not allowed():finish();return False
            return True
        except Exception:
            finish();return False

    def match(self,connection,anchor,rule,nonce,expected=None):
        lease=self.active.get(id(connection))
        if (lease is None or lease[0] is not connection or lease[1:4]!=(anchor,rule,nonce)
                or expected is not None and lease is not expected):
            return None # stale/mismatched nonce/instance cannot affect a newer watch.
        if lease[4]():return lease
        lease[5]();return None

    def current(self,connection,anchor,rule,nonce):
        return self.match(connection,anchor,rule,nonce) is not None


def historical_config_revision(config, revision):
    """Only a bounded literal serializable raw config, no evaluation or trace export."""
    if type(config) is not dict:return None
    stack=[(config,0)];nodes=4096;chars=48000
    while stack:
        value,depth=stack.pop();nodes-=1
        if nodes<0 or depth>20:return None
        if value is None or type(value) is bool:continue
        if type(value) is str:
            chars-=len(value)
            if chars<0:return None
        elif type(value) is int:
            if value.bit_length()>256:return None
        elif type(value) is float:
            if not isfinite(value):return None
        elif type(value) is list:
            if len(value)>256 or len(stack)+len(value)>nodes:return None
            stack.extend((item,depth+1) for item in value)
        elif type(value) is dict:
            if len(value)>256 or len(stack)+2*len(value)>nodes:return None
            if any(type(key) is not str for key in value):return None
            for key,item in value.items():stack.extend(((key,depth+1),(item,depth+1)))
        else:return None
    try:result=revision(config)
    except (ValueError,TypeError,OverflowError,RecursionError):return None
    return result if type(result) is str and re.fullmatch(r'[0-9a-f]{64}',result) else None


def historical_pin_token(key, *, actor, session, anchor, owner_id, rule, rule_id, native_id,
                         area_id, tag, owner_labels, rule_labels, revision):
    """Opaque same-session scope/revision receipt, no raw config or trace ID."""
    if (type(key) is not bytes or len(key)!=32 or any(type(value) is not str or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}',value)
            for value in (actor,session,native_id,area_id,tag)) or
            any(type(value) is not str or not re.fullmatch(r'[0-9a-f]{32}',value) for value in (owner_id,rule_id)) or
            type(anchor) is not str or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,160}',anchor) or
            type(rule) is not str or not re.fullmatch(r'automation\.[a-z0-9_]{1,128}',rule) or
            type(revision) is not str or not re.fullmatch(r'[0-9a-f]{64}',revision)):
        return None
    for labels in (owner_labels,rule_labels):
        if type(labels) not in (set,frozenset) or len(labels)>64 or tag not in labels or any(
                type(label) is not str or not re.fullmatch(r'[a-z0-9_]{1,128}',label) for label in labels):return None
    data=json.dumps(['pilotsuite/historical-pin/1',actor,session,anchor,owner_id,rule,rule_id,native_id,area_id,
                     tag,sorted(owner_labels),sorted(rule_labels),revision],separators=(',',':'),ensure_ascii=True)
    return hmac_new(key,data.encode(),sha256).hexdigest()


def attach_historical_pin_receipts(proofs, trace_revisions, before, after):
    """Add only an at-read matching revision; existing historical rows untouched otherwise."""
    if (type(before) is not HistoricalPinBasis or type(after) is not HistoricalPinBasis or
            before.rule!=after.rule or before.revision!=after.revision or before.token!=after.token or
            before.owner_row is not after.owner_row or before.rule_row is not after.rule_row or before.runtime is not after.runtime):
        return proofs
    # The sanitized receipt has no raw run ID. Ambiguous equivalent visible
    # identities therefore cannot acquire a pin revision, even if targets differ.
    identities=[tuple(row.get(key) for key in ('started','input','rule','action_path')) for row in proofs]
    result=[]
    for index,row in enumerate(proofs):
        if (row.get('rule')==before.rule and trace_revisions.get(index)==before.revision and
                identities.count(identities[index])==1):
            result.append({**row,'historical_pin_revision':before.token})
        else:result.append(row)
    return result


def field(obj, key):
    return obj.get(key) if isinstance(obj, Mapping) else getattr(obj, key, None)


def resolved_step_targets(entries, can_read):
    """Report only the explicit rendered destination, not a resulting device state."""
    if len(entries)!=1 or field(entries[0],'error'):
        return ()
    result=field(entries[0],'result')
    params=field(result,'params')
    if not isinstance(params,Mapping) or field(result,'running_script') is not False:
        return ()
    domain=params.get('domain')
    if domain not in ('light','switch','climate','fan','cover','media_player','vacuum','scene'):
        return ()
    target=params.get('target')
    data=params.get('service_data')
    if (not isinstance(target,Mapping) or set(target)!={'entity_id'} or not isinstance(data,Mapping)
            or {'entity_id','area_id','device_id','floor_id','label_id','exclude'} & set(data)):
        return ()
    ids=target['entity_id']
    if isinstance(ids,str):ids=[ids]
    if not isinstance(ids,(list,tuple)) or not 1<=len(ids)<=8:
        return ()
    pattern=re.compile(re.escape(domain)+r'\.[a-z0-9_]{1,128}')
    if any(not isinstance(entity,str) or not pattern.fullmatch(entity) or not can_read(entity) for entity in ids):
        return ()
    return tuple(sorted(set(ids)))


def project_trace(raw, binding, run_id, can_read=lambda _entity:False):
    return _project_trace(raw, binding, run_id, can_read)


def _project_trace(raw, binding, run_id, can_read, *, during_delay=False):
    if (not isinstance(raw, Mapping) or raw.get('domain') != 'automation'
            or raw.get('item_id') != binding.native_rule_id or raw.get('run_id') != run_id
            or raw.get('state') != ('running' if during_delay else 'stopped')
            or raw.get('not_triggered') or raw.get('error')
            or raw.get('script_execution') != (None if during_delay else 'finished')):
        return None
    steps = raw.get('trace')
    if not isinstance(steps, Mapping) or len(steps) > 160:
        return None
    triggers = [(key, rows) for key, rows in steps.items()
                if isinstance(key, str) and re.fullmatch(r'trigger/\d+', key)]
    if len(triggers) != 1:
        return None
    _, rows = triggers[0]
    if not isinstance(rows, (list, tuple)) or len(rows) != 1:
        return None
    trigger = field(field(rows[0], 'changed_variables'), 'trigger')
    if field(trigger, 'platform') not in ('state','numeric_state'):
        return None
    sensor = field(trigger, 'entity_id')
    if not isinstance(sensor, str) or sensor not in binding.inputs:
        return None
    after = field(trigger, 'to_state')
    cause = field(field(after, 'context'), 'id')
    context = raw.get('context')
    # HA's automation run assigns its own context with the triggering event as parent.
    if (field(after, 'entity_id') != sensor or not isinstance(cause, str) or not cause
            or not field(context, 'id') or field(context, 'parent_id') != cause):
        return None
    # A native action-step path proves a run reached a step, not a service dispatch.
    path=raw.get('last_step')
    if not isinstance(path,str) or not re.fullmatch(r'action/\d+(?:/[a-z_0-9]+)*',path):
        return None
    entries=steps.get(path)
    if not isinstance(entries,(list,tuple)) or not any(field(row,'path')==path for row in entries):
        return None
    targets=resolved_step_targets(entries,can_read)
    return {**({'resolved_targets':list(targets)} if targets else {}),'status':'confirmed_run','input':sensor,'rule':binding.rule,'action_path':path,
            'action_dispatch':'unconfirmed','effect':'unconfirmed'}


def _timestamp(value):
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value)
        except ValueError:
            return None
    return value if isinstance(value, datetime) and value.utcoffset() is not None else None


def _direct_targets(row, domain, service):
    # A timer or switch remains a literal singleton. An explicit light list
    # covers a small set of direct lights, never groups or implied members.
    maximum=8 if domain=='light' else 1
    # Both the native config and the rendered service call must have one
    # literal entity target. Data cannot add another targeting mechanism.
    if not isinstance(row, Mapping):
        return None
    target = row.get('target')
    data = row.get('service_data', row.get('data', {}))
    if (not isinstance(target, Mapping) or set(target) != {'entity_id'}
            or not isinstance(data, Mapping)
            or {'entity_id','area_id','device_id','floor_id','label_id','exclude'} & set(data)):
        return None
    if 'domain' in row:
        if row['domain'] != domain or row.get('service') != service:
            return None
    elif row.get('action', row.get('service')) != f'{domain}.{service}':
        return None
    ids=target['entity_id']
    if isinstance(ids,str):ids=(ids,)
    if (not isinstance(ids,(list,tuple)) or not 1<=len(ids)<=maximum
            or any(not isinstance(entity,str) or not re.fullmatch(domain+r'\.[a-z0-9_]{1,128}',entity)
                   for entity in ids)
            or len(set(ids))!=len(ids)):
        return None
    return tuple(sorted(ids))


def _plain_delay(row):
    return (isinstance(row, Mapping) and 'delay' in row
            and not set(row) - {'delay','alias','enabled'}
            and row.get('enabled',True) is True)


def _trailing_delay(config):
    actions = field(config,'actions') or field(config,'action')
    return actions[2] if isinstance(actions,(list,tuple)) and len(actions)==3 and _plain_delay(actions[2]) else None


def _active_action_pairs(config):
    """Enumerate literal candidates, not an assertion about a branch executing."""
    actions = field(config,'actions') or field(config,'action')
    if not isinstance(actions,(list,tuple)):
        return ()
    if len(actions) == 3 and _plain_delay(actions[2]):
        return (('action', actions[:2], None, None),)
    if 2<=len(actions)<=5:
        return (('action', actions, None, None),)
    if len(actions) != 1 or not isinstance(actions[0], Mapping):
        return ()
    wrapper = actions[0]
    if wrapper.get('enabled',True) is not True:
        return ()
    if not set(wrapper) - {'if','then','alias','enabled'}:
        guard, then = wrapper.get('if'), wrapper.get('then')
        if (isinstance(guard,(list,tuple)) and 1<=len(guard)<=12
                and isinstance(then,(list,tuple)) and 2<=len(then)<=5):
            return (('action/0/then', then, guard, 'then'),)
    if set(wrapper) - {'choose','default','alias','enabled'}:
        return ()
    branches=wrapper.get('choose')
    if not isinstance(branches,(list,tuple)) or not 1<=len(branches)<=8:
        return ()
    candidates=[]
    for index,branch in enumerate(branches):
        if not isinstance(branch,Mapping):
            return ()
        guard,sequence=branch.get('conditions'),branch.get('sequence')
        if not isinstance(guard,(list,tuple)) or not 1<=len(guard)<=12:
            return ()
        if isinstance(sequence,(list,tuple)) and 2<=len(sequence)<=5:
            candidates.append((f'action/0/choose/{index}/sequence',sequence,branches,index))
    return tuple(candidates)


def _direct_action_plan(actions):
    targets=set()
    plan=[]
    for action in actions:
        if not isinstance(action,Mapping) or action.get('enabled',True) is not True:
            return ()
        for domain,service in (('timer','start'),('light','turn_on'),('switch','turn_on')):
            if entities:=_direct_targets(action,domain,service):
                if targets.intersection(entities):return ()
                targets.update(entities)
                plan.append((domain,service,entities))
                break
        else:
            return ()
    if len(targets)>9 or sum(domain=='timer' for domain,_,_ in plan)!=1:
        return ()
    return tuple(plan)


def configured_active_pairs(config):
    """Resolve bounded distinct pairs before looking for a trace."""
    result=set()
    for _,actions,_,_ in _active_action_pairs(config):
        plan=_direct_action_plan(actions)
        if not plan:continue
        timer=next(entities[0] for domain,_,entities in plan if domain=='timer')
        result.update((timer,output) for domain,_,entities in plan if domain!='timer' for output in entities)
    return tuple(sorted(result))


def _exact_entry(steps, key):
    entries = steps.get(key)
    if (not isinstance(entries,(list,tuple)) or len(entries)!=1
            or field(entries[0],'path')!=key or field(entries[0],'error')):
        return None
    return entries[0]


def _literal_active_trigger(config, index, source):
    # The trace ordinal addresses the loaded direct trigger list, not a
    # search-by-entity or expanded group/blueprint/templated trigger.
    if (not isinstance(config,Mapping) or 'use_blueprint' in config
            or ('trigger' in config)==('triggers' in config)):
        return None
    rows=config.get('triggers',config.get('trigger'))
    if (not isinstance(rows,(list,tuple)) or not 1<=len(rows)<=64 or index>=len(rows)
            or any(not isinstance(row,Mapping) or ('trigger' in row)==('platform' in row)
                   for row in rows)):
        return None
    row=rows[index]
    if (len(row)>8 or set(row)-{'trigger','platform','entity_id','from','to','enabled','alias','id'}
            or row.get('trigger',row.get('platform'))!='state' or row.get('enabled',True) is not True
            or row.get('to')!='on' or ('from' in row and row['from']!='off')):
        return None
    entity=row.get('entity_id')
    if not (entity==source or isinstance(entity,(list,tuple)) and len(entity)==1 and entity[0]==source):
        return None
    ident=row.get('id',str(index))
    if type(ident) is not str or not 1<=len(ident)<=128 or '{{' in ident or '{%' in ident:
        return None
    return (source,row.get('from'),ident)


def _same_active_trigger(steps, key, trigger, source, current_config, recorded_config):
    ordinal=re.fullmatch(r'trigger/(0|[1-9][0-9]?)',key)
    if not ordinal or not _exact_entry(steps,key):
        return False
    index=int(ordinal[1])
    current=_literal_active_trigger(current_config,index,source)
    return (current is not None and current==_literal_active_trigger(recorded_config,index,source)
            and field(trigger,'idx')==str(index) and field(trigger,'id')==current[2]
            and field(trigger,'for') is None and field(trigger,'attribute') is None)


def project_active_path(raw, binding, run_id, **kwargs):
    rows=project_active_paths(raw,binding,run_id,**kwargs)
    return rows[0] if len(rows)==1 else None


def project_active_paths(raw, binding, run_id, *, current_config, get_state, can_use, now, rule_enabled_since, include_coarse=False):
    """Prove current states; the redacted aggregate may retain only timer/output evidence.

    The selected current graph needs the exact recorded and loaded literal
    trigger. A valid older run can still own the observed timer/output
    without proving the current rule's input edge after a config edit.
    """
    running=field(raw,'state')=='running'
    delay=raw.get('last_step')=='action/2' and _trailing_delay(current_config) if isinstance(raw,Mapping) else None
    if delay and delay!=_trailing_delay(raw.get('config')):
        return ()
    if running and not delay:
        return ()
    receipt = _project_trace(raw, binding, run_id, lambda _entity:False, during_delay=running)
    if not receipt or not receipt['input'].startswith('binary_sensor.'):
        return ()
    steps = raw['trace']
    # Prove a true binary motion edge, not an attribute change/numeric trigger.
    trigger_key,trigger = next((key,field(field(rows[0], 'changed_variables'), 'trigger'))
                   for key,rows in steps.items() if isinstance(key,str) and re.fullmatch(r'trigger/\d+',key))
    old, new = (field(trigger, key) for key in ('from_state','to_state'))
    if (field(trigger, 'platform') != 'state' or field(old,'entity_id') != receipt['input']
            or field(old,'state') != 'off' or field(new,'state') != 'on'):
        return ()
    # The current enabled interval must already have begun before this
    # actual off->on trigger. Turning the rule back on cannot revive the
    # earlier timer/output context. Equal timestamps do not prove ordering.
    trigger_time=_timestamp(field(new,'last_changed'))
    started=_timestamp(field(raw.get('timestamp'),'start'))
    if (not isinstance(rule_enabled_since,datetime) or rule_enabled_since.utcoffset() is None
            or not trigger_time or not started or not rule_enabled_since < trigger_time <= started <= now):
        return ()
    sensor_state = get_state(receipt['input'])
    sensor_attrs=field(sensor_state,'attributes')
    if (field(sensor_state,'entity_id')!=receipt['input'] or field(sensor_state,'state') not in ('on','off')
            or not isinstance(sensor_attrs,Mapping) or sensor_attrs.get('device_class') not in ('motion','occupancy','presence')
            or any(key in sensor_attrs and sensor_attrs[key] is not False for key in ('restored','assumed_state'))):
        return ()
    exact_trigger=_same_active_trigger(steps,trigger_key,trigger,receipt['input'],current_config,raw.get('config'))
    if not exact_trigger and not include_coarse:return ()
    current, recorded = (next((pair for pair in _active_action_pairs(conf)
                               if (raw['last_step']==f'{pair[0]}/{len(pair[1])-1}'
                                   or (delay and pair[0]=='action' and len(pair[1])==2))),None)
                         for conf in (current_config,raw.get('config')))
    if not current or not recorded or current[0]!=recorded[0] or current[2]!=recorded[2]:
        return ()
    prefix,actions,guard,choice=current
    plan=_direct_action_plan(actions)
    if not plan or plan!=_direct_action_plan(recorded[1]):return ()
    keys=tuple(f'{prefix}/{index}' for index in range(len(plan)))
    extra={key for key in steps if isinstance(key,str) and key.startswith('action/')}-set(keys)
    if delay:
        wait=field(_exact_entry(steps,'action/2'),'result')
        seconds=field(wait,'delay')
        if type(seconds) not in (int,float) or not 0<seconds<float('inf') or field(wait,'done') is not (not running):
            return ()
        extra.discard('action/2')
    actual_choice=field(field(_exact_entry(steps,'action/0'),'result'),'choice')
    if guard is None:
        if extra:
            return ()
    elif choice=='then':
        if (any(key not in ('action/0','action/0/if') and not key.startswith('action/0/if/') for key in extra)
                or actual_choice!='then'
                or field(field(_exact_entry(steps,'action/0/if'),'result'),'result') is not True):
            return ()
    else:
        if type(actual_choice) is not int or choice!=actual_choice:
            return ()
        checked=[f'action/0/choose/{index}' for index in range(choice+1)]
        if (any(field(field(_exact_entry(steps,branch),'result'),'result') is not (index==choice)
                for index,branch in enumerate(checked))
                or any(key!='action/0' and not any(key==branch or key.startswith(branch+'/conditions/')
                                                    for branch in checked) for key in extra)):
            return ()
    context = raw['context']
    context_id = field(context, 'id')
    if not isinstance(context_id, str) or not context_id:
        return ()
    timer_evidence=None
    outputs=[]
    for index,((domain,service,entities),key) in enumerate(zip(plan,keys,strict=True),start=1):
        step=_exact_entry(steps,key)
        if step is None:return ()
        timestamp = _timestamp(field(step, 'timestamp'))
        result = field(step, 'result')
        params = field(result, 'params')
        if not timestamp or not timestamp <= now or field(result,'running_script') is not False:
            return ()
        expected='active' if domain=='timer' else 'on'
        if _direct_targets(params,domain,service)!=entities:
            return ()
        for entity in entities:
            if not can_use(entity):continue
            state=get_state(entity)
            attrs=field(state,'attributes')
            if not isinstance(attrs,Mapping) or attrs.get('assumed_state') or attrs.get('restored'):
                continue
            updated=_timestamp(field(state,'last_updated'))
            reported=_timestamp(field(state,'last_changed')) if domain!='timer' else updated
            if (field(state,'entity_id')!=entity or field(state,'state')!=expected
                    or not reported or not updated or not timestamp<=reported<=updated<=now
                    or field(field(state,'context'),'id')!=context_id):
                continue
            if domain=='timer':
                timer_evidence=(entity,state,updated,index)
            else:
                outputs.append((domain,entity,updated,index))
    if not timer_evidence or not outputs:return ()
    timer,timer_state,timer_updated,timer_index=timer_evidence
    expiry=_timestamp(field(field(timer_state,'attributes'),'finishes_at'))
    if not expiry or not now<expiry:return ()
    return tuple({**({'waiting':True} if running and exact_trigger else {}),
        **({'step_number':index,'output_step':keys[index-1],
            'timer_step_number':timer_index,'timer_step':keys[timer_index-1]} if exact_trigger else {}),
        **({'input':receipt['input'],'rule':binding.rule} if exact_trigger else {}),
        'timer':timer,output_domain:output,
        'finishes_at':expiry.isoformat(),'timer_updated':timer_updated.isoformat(),
        output_domain+'_updated':output_updated.isoformat(),
        'timer_context':context_id,output_domain+'_context':context_id}
        for output_domain,output,output_updated,index in outputs)


async def read_brain_run(*, resolve_scope, read_trace, run_id, can_read=lambda _entity:False):
    """resolve_scope rechecks actor identity, admin parity, and read permission.

    Each call returns a current BrainBinding or None. read_trace is Core's async
    trace getter bound to hass. Browser supplies only an exact selected run id.
    """
    if not isinstance(run_id, str) or not re.fullmatch(r'[0-9a-f]{32}', run_id):
        return None
    before = await resolve_scope()
    if not isinstance(before, BrainBinding) or not before.inputs:
        return None
    try:
        raw = await read_trace('automation.' + before.native_rule_id, run_id)
    except (KeyError, TimeoutError):
        return None
    after = await resolve_scope()
    if before != after:
        return None
    return project_trace(raw, before, run_id, can_read)


def bind_native_scope(user, anchor, rule, native_rule_id, sensors, permitted_rules, *, read_policy='read'):
    """Build only from a freshly validated zone anchor and its explicit registry memberships.

    Core trace/get is admin-only. Keep that boundary even though the receipt is
    reduced. Check per-entity read permission again, including for admins.
    """
    identities = (anchor, rule)
    if (not user or not user.is_admin or not all(isinstance(value,str) for value in (anchor,rule,native_rule_id))
            or not re.fullmatch(r'binary_sensor\.[a-z0-9_]{1,160}', anchor)
            or not re.fullmatch(r'automation\.[a-z0-9_]{1,160}', rule)
            or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', native_rule_id)
            or rule not in permitted_rules
            or not all(user.permissions.check_entity(entity, read_policy) for entity in identities)):
        return None
    inputs = frozenset(sensor for sensor in sensors
                       if isinstance(sensor,str)
                       and re.fullmatch(r'(?:binary_sensor|sensor)\.[a-z0-9_]{1,160}', sensor)
                       and user.permissions.check_entity(sensor, read_policy))
    return BrainBinding(anchor, rule, native_rule_id, inputs)


def literal_global_condition_parts(current_config):
    if (not isinstance(current_config,Mapping) or current_config.get('variables')
            or current_config.get('trigger_variables') or 'use_blueprint' in current_config):return None
    triggers=current_config.get('triggers',current_config.get('trigger'))
    conditions=current_config.get('conditions',current_config.get('condition'))
    # Deliberately only one direct top-level condition, one literal state trigger.
    # Unknown, multi-entity, template, nested and duration semantics are excluded.
    if not isinstance(triggers,list) or len(triggers)!=1 or not isinstance(conditions,list) or len(conditions)!=1:return None
    trigger,condition=triggers[0],conditions[0]
    if (not isinstance(trigger,Mapping) or not isinstance(condition,Mapping)
            or set(trigger)-{'trigger','platform','entity_id','from','to','id','alias'}
            or trigger.get('trigger',trigger.get('platform'))!='state'
            or ('trigger' in trigger and 'platform' in trigger)
            or set(condition)-{'condition','entity_id','state','alias'} or condition.get('condition')!='state'):
        return None
    source,guard=trigger.get('entity_id'),condition.get('entity_id')
    want=condition.get('state');to=trigger.get('to');before=trigger.get('from')
    if (not all(isinstance(v,str) and v for v in (source,guard,want,to))
            or want in ('unknown','unavailable') or to in ('unknown','unavailable')
            or any('{{' in v or '{%' in v for v in (want,to))
            or ('from' in trigger and (not isinstance(before,str) or before in ('unknown','unavailable') or '{{' in before or '{%' in before))):
        return None
    return trigger,condition


def _literal_condition_trace(raw, binding, run_id, current_config, can_read, terminals):
    """Shared existing literal trigger/condition proof, not a run outcome."""
    if (not isinstance(raw, Mapping) or not isinstance(current_config, Mapping)
            or raw.get('config') != current_config or raw.get('domain') != 'automation'
            or raw.get('item_id') != binding.native_rule_id or raw.get('run_id') != run_id
            or raw.get('state') != 'stopped' or raw.get('not_triggered') or raw.get('error')
            or raw.get('blueprint_inputs') is not None or current_config.get('variables')
            or current_config.get('trigger_variables') or 'use_blueprint' in current_config):
        return None
    outcome=raw.get('script_execution')
    if outcome not in terminals:return None
    parts=literal_global_condition_parts(current_config)
    if not parts:return None
    trigger,condition=parts
    source,guard=trigger['entity_id'],condition['entity_id']
    want,to,before=condition['state'],trigger['to'],trigger.get('from')
    if source not in binding.inputs or guard not in binding.inputs or not can_read(source) or not can_read(guard):return None
    steps=raw.get('trace')
    if not isinstance(steps,Mapping) or not 3<=len(steps)<=160:return None
    def one(path):
        rows=steps.get(path)
        if not isinstance(rows,(list,tuple)) or len(rows)!=1 or field(rows[0],'path')!=path or field(rows[0],'error'):return None
        return rows[0]
    start,end=(_timestamp(field(raw.get('timestamp'),k)) for k in ('start','finish'))
    if start is None or end is None or end<start:return None
    top,leaf,tr=one('condition/0'),one('condition/0/entity_id/0'),one('trigger/0')
    if not top or not leaf or not tr:return None
    actual=field(field(tr,'changed_variables'),'trigger')
    old,new=field(actual,'from_state'),field(actual,'to_state')
    ctx=field(new,'context');cause=field(ctx,'id');runctx=raw.get('context')
    if (field(actual,'platform')!='state' or field(actual,'idx')!='0'
            or field(actual,'id')!=trigger.get('id','0') or field(actual,'entity_id')!=source
            or field(actual,'for') is not None or field(actual,'attribute') is not None
            or field(old,'entity_id')!=source or field(new,'entity_id')!=source
            or not isinstance(field(old,'state'),str) or field(old,'state') in ('unknown','unavailable',to)
            or (before is not None and field(old,'state')!=before) or field(new,'state')!=to
            or not isinstance(cause,str) or not cause or field(runctx,'parent_id')!=cause
            or not isinstance(field(runctx,'id'),str) or not field(runctx,'id') or field(runctx,'id')==cause):return None
    top_result,leaf_result=field(top,'result'),field(leaf,'result')
    if not isinstance(top_result,Mapping) or not isinstance(leaf_result,Mapping):return None
    passed=outcome!='failed_conditions';observed=leaf_result.get('state')
    if (top_result.get('result') is not passed or leaf_result.get('result') is not passed
            or leaf_result.get('wanted_state')!=want or not isinstance(observed,str)
            or observed in ('unknown','unavailable') or (observed==want) is not passed):return None
    stamps=[_timestamp(field(x,'timestamp')) for x in (tr,top,leaf)]
    if any(stamp is None or not start<=stamp<=end for stamp in stamps) or stamps!=sorted(stamps):return None
    return guard,start,end,stamps[-1],steps,one,passed


def project_literal_global_condition(raw, binding, run_id, current_config, can_read):
    """One retained literal-state condition outcome; never a run or effect count.

    The caller binds the live loaded rule revision, actual trusted trace
    source and current scope. This original condition denominator is unchanged.
    """
    proof=_literal_condition_trace(raw,binding,run_id,current_config,can_read,('failed_conditions','finished'))
    if proof is None:return None
    guard,start,_end,_condition_end,steps,one,passed=proof
    expected={'trigger/0','condition/0','condition/0/entity_id/0'}
    if not passed:
        if set(steps)!=expected or raw.get('last_step')!='condition/0/entity_id/0':return None
    else:
        if not set(steps)>expected or any(not isinstance(key,str) or not re.fullmatch(r'action/\d+',key) or one(key) is None for key in set(steps)-expected):return None
        if raw.get('last_step') not in set(steps)-expected or project_trace(raw,binding,run_id) is None:return None
    return {'condition':guard,'outcome':'passed' if passed else 'blocked','started':start.isoformat()}


def _project_wait_timeout_stop(raw, binding, run_id, current_config, can_read):
    """One positive historical terminal timeout proof on the same Native read.

    Both pinned stock Core .12.2/.12.3 set wait.remaining=0, timeout=True and
    raise _AbortScript from TimeoutError only for an explicit abort policy.
    A generic aborted run, configured timeout or reached ordinal is not proof.
    """
    if (not isinstance(raw,Mapping) or raw.get('script_execution')!='aborted'
            or type(run_id) is not str or not re.fullmatch(r'[a-f0-9]{32}',run_id)
            or 'error' in raw or 'not_triggered' in raw or 'blueprint_inputs' not in raw
            or type(current_config) is not dict or any(key in current_config for key in ('variables','trigger_variables','use_blueprint'))
            or any(a in current_config and b in current_config for a,b in (('triggers','trigger'),('conditions','condition'),('actions','action')))):
        return None
    proof=_literal_condition_trace(raw,binding,run_id,current_config,can_read,('aborted',))
    if proof is None:return None
    _guard,_start,end,condition_end,steps,one,_passed=proof
    # The existing scope checks still surround the read. In addition, compare
    # exact bounded typed raw revisions, not Python's bool/int equality.
    from .automation_yaml import revision
    from .brain_topology import _configured_conditional_wait, _configured_literal_duration
    current_revision=historical_config_revision(current_config,revision)
    if current_revision is None or historical_config_revision(raw.get('config'),revision)!=current_revision:return None
    if end>datetime.now(timezone.utc):return None
    path=raw.get('last_step')
    if type(path) is not str or not re.fullmatch(r'action/(?:0|[1-9][0-9]?)',path):return None
    ordinal=int(path.rsplit('/',1)[1]);actions=current_config.get('actions',current_config.get('action'))
    # Only direct flat rule actions, no nested path or child-run inference.
    if (type(actions) is not list or not 1<=len(actions)<=64 or ordinal>=len(actions)
            or any(type(row) is not dict or set(row)&{'choose','if','repeat','parallel','sequence','then','else','default'} for row in actions)):
        return None
    action=actions[ordinal];kind=_configured_conditional_wait(action)
    if kind not in ('wait_template','wait_for_trigger') or action.get('continue_on_timeout') is not False or action.get('continue_on_error',False) is not False:return None
    timeout=action.get('timeout')
    # Existing literal forms, or the opaque explicit template string of a
    # loaded stock row. Never calculate a configured or observed duration.
    if not (_configured_literal_duration(timeout) or type(timeout) is str and 0<len(timeout)<=4096 and any(token in timeout for token in ('{{','{%'))):return None
    prefix={'trigger/0','condition/0','condition/0/entity_id/0'}
    if set(steps)!=prefix|{'action/'+str(index) for index in range(ordinal+1)}:return None
    # No child trace, template error, ambiguous prior row or impossible order.
    for key in prefix:
        row=one(key)
        if not isinstance(row,Mapping) or set(row)&{'child_id','template_errors','error'}:return None
    previous=condition_end
    for index in range(ordinal):
        row=one('action/'+str(index))
        stamp=_timestamp(field(row,'timestamp'))
        if (not isinstance(row,Mapping) or set(row)&{'child_id','template_errors','error'}
                or stamp is None or not previous<=stamp<=end):return None
        previous=stamp
    rows=steps[path]
    if not isinstance(rows,(list,tuple)) or len(rows)!=1:return None
    row=rows[0];stamp=_timestamp(field(row,'timestamp'))
    if (not isinstance(row,Mapping) or set(row) not in ({'path','timestamp','result','error'},{'path','timestamp','result','error','changed_variables'})
            or ('changed_variables' in row and not isinstance(row['changed_variables'],Mapping))
            or row.get('path')!=path or row.get('error')!='TimeoutError' or stamp is None or not previous<=stamp<=end):return None
    result=row.get('result')
    if not isinstance(result,Mapping) or set(result)!={'wait','timeout'} or result.get('timeout') is not True:return None
    wait=result.get('wait')
    keys={'remaining','completed'}|({'trigger'} if kind=='wait_for_trigger' else set())
    if (not isinstance(wait,Mapping) or set(wait)!=keys or type(wait.get('remaining')) not in (int,float)
            or wait['remaining']!=0 or wait.get('completed') is not False or ('trigger' in keys and wait['trigger'] is not None)):
        return None
    return end.astimezone(timezone.utc)


def retained_literal_condition_review(rows, binding, current_config, can_read):
    """Aggregate at most five *newest already selected* retained run records.

    No denominator for unqualified/manual/revision/ambiguous traces, no
    historical hit score, and no implication of exhaustive automation runs.
    Caller must resolve retention order and current session/revision scope.
    """
    from itertools import islice
    qualified=[];timeouts=[];seen=set()
    for raw in islice(rows,5):
        run=field(raw,'run_id')
        if not isinstance(run,str) or not run or run in seen:continue
        seen.add(run)
        item=project_literal_global_condition(raw,binding,run,current_config,can_read)
        if item:qualified.append(item)
        elif (finished:=_project_wait_timeout_stop(raw,binding,run,current_config,can_read)) is not None:timeouts.append(finished)
    # Positive-only, separate historical terminal reason. An omitted field is
    # unknown, never evidence of zero timeouts. Do not mix the denominators.
    observed=({'observed_wait_timeout_stops':{'count':len(timeouts),'latest_finished_at':max(timeouts).isoformat()}} if timeouts else {})
    if not qualified:return {'status':'unknown','coverage':'retained_qualified_only',**observed}
    return {'status':'observed','coverage':'retained_qualified_only','condition':qualified[0]['condition'],
            'qualified':len(qualified),'blocked':sum(item['outcome']=='blocked' for item in qualified),
            'passed':sum(item['outcome']=='passed' for item in qualified),'oldest':min(item['started'] for item in qualified),**observed}
