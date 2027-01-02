"""Owner-requested *declaration* comparison, never a macro loader or evaluator.

Alias selection applies only to a detached copy supplied to the existing strict
read-only matchers. It cannot grant membership, a helper action or a runtime role.
"""
from collections import defaultdict
from copy import deepcopy
import json
import re

FILES = {"presence": "pilotsuite_presence_v1.jinja",
         "request": "pilotsuite_light_request_v1.jinja",
         "daylight": "pilotsuite_daylight_v1.jinja"}
VARIABLE = "_pilotsuite_presence_seconds_v1"
ROLES = (*FILES, "duration_variable")
FILENAME = re.compile(r"[a-z][a-z0-9_-]{0,87}\.jinja\Z")
VARNAME = re.compile(r"_[a-z][a-z0-9_]{0,118}\Z")
IMPORT = re.compile(r"({%\s*from\s+')([a-z][a-z0-9_-]{0,87}\.jinja)('\s+import\s+)([a-z_]+(?:\s*,\s*[a-z_]+)*)(\s+with context)?(\s*%})")
PRESENCE_NAMES = {"nachlauf_sekunden", "progressiver_nachlauf", "abgangsdaten", "rueckkehrfenster", "impulsfenster"}
WRAPPER = re.compile(r"\A({%\s*from 'pilotsuite_light_request_v1\.jinja' import frist\s*%}{%\s*set f=frist\|as_function\s*%}{{\s*f\('input_text\.[a-z0-9_]{1,192}',\s*)(_[a-z][a-z0-9_]{0,118})(\)\s*}})\s*\Z")


def _role(match):
    names = {x.strip() for x in match[4].split(",")}
    if "nachlauf_sekunden" in names and names <= PRESENCE_NAMES:
        return "presence"
    if names in ({"frist"}, {"auftrag_lesen"}):
        return "request"
    if names == {"plan"}:
        return "daylight"
    return None


def _imports(value):
    if not isinstance(value, str) or len(value) > 8192:
        return ()
    # Do not see a commented import as a candidate. Match only a complete
    # literal declaration; no paths, expressions, double quotes or aliases.
    value = re.sub(r"{#.*?#}", "", value, flags=re.S)
    return tuple((role, m[2]) for m in IMPORT.finditer(value) if (role := _role(m)))


def _actions(cfg):
    """Only configured action lists. No search in titles, descriptions or input YAML."""
    if not isinstance(cfg, dict) or "use_blueprint" in cfg or "action" in cfg and "actions" in cfg:
        return []
    stack = [(cfg.get("actions", cfg.get("action", [])), 0)]
    rows = []
    while stack:
        actions, depth = stack.pop()
        if depth > 12 or not isinstance(actions, list):
            raise ValueError("unqualified action structure")
        for action in actions:
            if not isinstance(action, dict):
                raise ValueError("unqualified action")
            if action.get("enabled", True) is not True:
                continue
            rows.append(action)
            if len(rows) + len(stack) > 4096:
                raise ValueError("action limit")
            for key in ("then", "else", "default", "sequence", "parallel"):
                if key in action:
                    stack.append((action[key], depth + 1))
            branches = action.get("choose", [])
            if not isinstance(branches, list) or not all(isinstance(row, dict) for row in branches):
                raise ValueError("unqualified branches")
            for row in branches:
                if row.get("enabled", True) is True and "sequence" in row:
                    stack.append((row["sequence"], depth + 1))
            repeat = action.get("repeat")
            if isinstance(repeat, dict) and "sequence" in repeat:
                stack.append((repeat["sequence"], depth + 1))
    return rows


def _prepared(cfg):
    if not isinstance(cfg,dict) or "use_blueprint" in cfg or "action" in cfg and "actions" in cfg:
        return None
    try:
        # Keep the optional review bounded even on exceptionally large
        # configurations. json serialization is not an evaluation of Jinja.
        if len(json.dumps(cfg, allow_nan=False)) > 262144:
            return None
        return _actions(cfg)
    except (ValueError, TypeError, RecursionError, OverflowError):
        return None


def discover(configs):
    """Return observed literal import candidates, not a role assignment."""
    found = {role: defaultdict(set) for role in ROLES}
    omitted = 0
    for eid, cfg in configs.items():
        actions = _prepared(cfg)
        if actions is None:
            omitted += 1
            continue
        for action in actions:
            variables = action.get("variables")
            if isinstance(variables, dict):
                for key, value in variables.items():
                    refs = _imports(value)
                    for role, name in refs:
                        found[role][name].add(eid)
                    if isinstance(key, str) and VARNAME.fullmatch(key) and any(r == "presence" for r, _ in refs):
                        found["duration_variable"][key].add(eid)
            if action.get("action", action.get("service")) == "timer.start" and isinstance(action.get("data"), dict):
                for role, name in _imports(action["data"].get("duration")):
                    found[role][name].add(eid)
    overflow = any(len(rows) > 64 for rows in found.values())
    candidates = {role: [{"name": source, "rule_count": len(rules)}
                         for source, rules in sorted(rows.items())[:64]]
                  for role, rows in found.items()}
    return candidates, omitted, overflow


def choice(candidates, selection):
    if (not isinstance(selection, dict) or not selection or set(selection) - set(ROLES)
            or not any(k in FILES for k in selection)):
        raise ValueError("invalid selection")
    for role, name in selection.items():
        grammar = VARNAME if role == "duration_variable" else FILENAME
        if not isinstance(name, str) or not grammar.fullmatch(name) or not any(
                row["name"] == name for row in candidates[role]):
            raise ValueError("unobserved candidate")
        if role in FILES and name in FILES.values() and name != FILES[role]:
            raise ValueError("different neutral role")
    if len(set(selection.get(k) for k in FILES if k in selection)) != sum(k in selection for k in FILES):
        raise ValueError("ambiguous roles")
    return dict(selection)


def _normalize(value, selection, used):
    if not isinstance(value, str) or len(value) > 8192:
        return value

    def replace(m):
        role = _role(m)
        if role and selection.get(role) == m[2]:
            used.add(role)
            return m[1] + FILES[role] + m[3] + m[4] + (m[5] or "") + m[6]
        return m[0]

    # Preserve comments verbatim and never count an import-like comment.
    pieces = re.split(r"({#.*?#})", value, flags=re.S)
    value = "".join(p if p.startswith("{#") else IMPORT.sub(replace,p) for p in pieces)
    m = WRAPPER.fullmatch(value)
    if m and selection.get("duration_variable") == m[2]:
        used.add("duration_variable")
        return m[1] + VARIABLE + m[3]
    return value


def compare(configs, selection, adaptive_matcher, light_matcher):
    """Use the original neutral matchers on a private transient copy only.

    The return describes their *syntactic* declaration matches. Even an exact
    match cannot verify the loaded template contents or semantic equivalence.
    """
    matches = []
    for eid, cfg in configs.items():
        if _prepared(cfg) is None:
            continue
        try:
            proposed = deepcopy(cfg)
            if not isinstance(proposed, dict):
                continue
            variable = selection.get("duration_variable")
            if variable and variable != VARIABLE:
                # The canonical name must not already exist in the source;
                # avoid aliasing two distinct variables into one binding.
                if re.search(r"(?<![a-z0-9_])" + re.escape(VARIABLE) + r"(?![a-z0-9_])", json.dumps(cfg)):
                    continue
                root_vars = proposed.get("variables")
                if isinstance(root_vars, dict) and variable in root_vars:
                    continue
            used = set()
            for action in _actions(proposed):
                variables = action.get("variables")
                if isinstance(variables, dict):
                    if variable in variables and variable != VARIABLE:
                        variables[VARIABLE] = variables.pop(variable)
                        used.add("duration_variable")
                    for key, value in list(variables.items()):
                        variables[key] = _normalize(value, selection, used)
                if variable and action.get("response_variable") == variable:
                    action["response_variable"] = VARIABLE
                if action.get("action", action.get("service")) == "timer.start" and isinstance(action.get("data"), dict):
                    data = action["data"]
                    if "duration" in data:
                        data["duration"] = _normalize(data["duration"], selection, used)
            kinds = []
            if used & {"presence", "request", "duration_variable"}:
                result = adaptive_matcher(proposed)
                if result and result != adaptive_matcher(cfg):
                    kinds.append("adaptive-declaration")
            if used & {"daylight", "request"}:
                result = light_matcher(proposed)
                previous = light_matcher(cfg)
                if result and result.get("plan") and result["plan"] != (previous or {}).get("plan"):
                    kinds.append("daylight-declaration")
            if kinds:
                matches.append({"entity_id": eid, "kinds": kinds})
        except (ValueError, TypeError, RecursionError, OverflowError):
            continue
    return matches
