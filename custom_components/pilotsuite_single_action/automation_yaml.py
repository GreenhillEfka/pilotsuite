"""One existing Core-managed automation, sharing Core's immutable save boundary."""
import asyncio
from difflib import unified_diff
from hashlib import sha256
import inspect
import json
import os
from pathlib import Path
import re
from uuid import uuid4

import yaml


RULE_ID=re.compile(r'[A-Za-z0-9_-]{1,128}')
TEXT_LIMIT=48_000
_TOKEN_LIMIT=9000


class UniqueSafeLoader(yaml.SafeLoader):
    def construct_mapping(self,node,deep=False):
        if not isinstance(node,yaml.nodes.MappingNode):
            raise yaml.YAMLError('Expected mapping')
        seen=set()
        for key,_ in node.value:
            if key.tag!='tag:yaml.org,2002:str' or key.value in seen or key.value=='<<':
                raise yaml.YAMLError('Duplicate or non-text key')
            seen.add(key.value)
        return super().construct_mapping(node,deep=deep)


def parse_draft(text,rule_id):
    """No aliases/includes/custom tags, and never permit changing the original ID."""
    if type(text) is not str or len(text)>TEXT_LIMIT:
        raise ValueError('YAML ist zu groß.')
    depth=0
    try:
        for index,token in enumerate(yaml.scan(text,Loader=UniqueSafeLoader)):
            if (index>=_TOKEN_LIMIT or isinstance(token,(yaml.tokens.AliasToken,yaml.tokens.AnchorToken,
                    yaml.tokens.TagToken,yaml.tokens.DirectiveToken))):
                raise ValueError('YAML-Verweise und Tags sind in dieser Ansicht nicht erlaubt.')
            if isinstance(token,(yaml.tokens.BlockMappingStartToken,yaml.tokens.BlockSequenceStartToken,
                                 yaml.tokens.FlowMappingStartToken,yaml.tokens.FlowSequenceStartToken)):depth+=1
            if isinstance(token,(yaml.tokens.BlockEndToken,yaml.tokens.FlowMappingEndToken,yaml.tokens.FlowSequenceEndToken)):depth-=1
            if depth>20:raise ValueError('YAML ist zu tief verschachtelt.')
        draft=yaml.load(text,Loader=UniqueSafeLoader)
    except yaml.YAMLError as exc:
        mark=getattr(exc,'problem_mark',None)
        where=f' (Zeile {mark.line+1}, Spalte {mark.column+1})' if mark else ''
        raise ValueError('YAML-Syntax ungültig oder Schlüssel doppelt'+where+'.') from None
    if type(draft) is not dict:
        raise ValueError('Der Entwurf muss genau eine Automation enthalten.')
    if 'id' in draft and str(draft['id'])!=rule_id:
        raise ValueError('Die Kennung der Originalregel darf nicht geändert werden.')
    draft['id']=rule_id
    try:
        json.dumps(draft,allow_nan=False)
    except (TypeError,ValueError):
        raise ValueError('Nicht unterstützter Wert im YAML-Entwurf.') from None
    return draft


def revision(rule):
    return sha256(json.dumps(rule,sort_keys=True,ensure_ascii=False,allow_nan=False).encode()).hexdigest()


def plain_yaml(rule):
    return yaml.safe_dump(json.loads(json.dumps(rule,allow_nan=False)),sort_keys=False,allow_unicode=True)


def difference(before,after):
    return ''.join(unified_diff(plain_yaml(before).splitlines(keepends=True),
                                plain_yaml(after).splitlines(keepends=True),
                                fromfile='Original',tofile='Entwurf'))


def native_edit_view(hass):
    """Fail closed if this Core does not expose the known native handler and lock."""
    from homeassistant.components.config.automation import EditAutomationConfigView
    from homeassistant.config import AUTOMATION_CONFIG_PATH
    path='/api/config/automation/config/{config_key}'
    http=getattr(hass,'http',None)
    found=[]
    for route in http.app.router.routes() if http is not None else ():
        if route.method!='POST' or getattr(route.resource,'canonical',None)!=path:continue
        try:view=inspect.getclosurevars(route.handler).nonlocals.get('view')
        except TypeError:continue
        if (type(view) is EditAutomationConfigView and view.url==path and view.path==AUTOMATION_CONFIG_PATH
                and isinstance(view.mutation_lock,asyncio.Lock) and callable(view.data_validator)
                and callable(view.post_write_hook)):
            found.append(view)
    return found[0] if len(found)==1 else None


def one_existing(rows,rule_id):
    if not isinstance(rows,list) or len(rows)>20_000:return None
    candidates=[row for row in rows if isinstance(row,dict) and str(row.get('id'))==rule_id]
    if len(candidates)!=1 or any(not isinstance(row,dict) or 'id' not in row for row in rows):
        return None  # The native writer would assign IDs to unrelated ID-less entries.
    return candidates[0]


def save_rollback(root,rule):
    """Keep the original single rule in a private, non-overwriting local backup."""
    folder=Path(root)/'.storage'/'pilotsuite-automation-backups'
    folder.mkdir(mode=0o700,parents=True,exist_ok=True)
    data=plain_yaml(rule)
    if len(data)>TEXT_LIMIT:
        raise ValueError('Automation ist für die gezielte Sicherung zu groß.')
    path=folder/(uuid4().hex+'.bak')
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w',encoding='utf-8') as file:
        file.write(data)
        file.flush()
        os.fsync(file.fileno())
