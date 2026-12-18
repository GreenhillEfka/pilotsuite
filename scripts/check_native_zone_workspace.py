"""Run from repository root; no HA instance or device dependencies."""
import ast
from pathlib import Path
from types import SimpleNamespace as N

path = Path("custom_components/pilotsuite_single_action/native.py")
tree = ast.parse(path.read_text())
fn = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "workspace_listing")
namespace = {}
exec(compile(ast.Module(body=[fn], type_ignores=[]), str(path), "exec"), namespace)
entities = {}


def row(entity, *, anchor=False, disabled=False, hidden=False):
    entities[entity] = N(entity_id=entity, domain=entity.partition(".")[0],
                         labels={"habitus_zone"} if anchor else set(),
                         disabled=disabled, hidden_by=hidden)


for i in range(13):
    row(f"binary_sensor.zone{i}", anchor=True)
    row(f"light.lamp{i}")
row("binary_sensor.secret", anchor=True)
row("binary_sensor.disabled", anchor=True, disabled=True)
row("binary_sensor.hidden", anchor=True, hidden=True)
row("light.private")
row("light.group")
row("script.shutdown")
row("scene.accent")
states = {entity: N(name=entity, state="on", attributes={"device_class": "occupancy"}) for entity in entities}
user = N(permissions=N(check_entity=lambda entity, policy: not entity.endswith(("secret", "private"))))
seen = []


def current(_hass, anchor, entity):
    seen.append((anchor, entity))
    if anchor.removeprefix("binary_sensor.zone") == entity.removeprefix("light.lamp"):
        return None, states[entity]
    return None


namespace.update(current=current, DOMAINS=("light",), POLICY_READ="read")

def read(anchor=None):
    return namespace["workspace_listing"](N(states=states), N(entities=entities), user, anchor)


assert len(read()["zones"]) == 13
for i in range(13):
    assert read(f"binary_sensor.zone{i}")["members"] == [
        {"entity": f"light.lamp{i}", "name": f"light.lamp{i}"}]
for forbidden in ("secret", "disabled", "hidden"):
    assert read("binary_sensor." + forbidden) is None
assert all(entity not in ("light.private", "script.shutdown", "scene.accent")
           for _, entity in seen)
assert any(entity == "light.group" for _, entity in seen)  # current() rejects it.
states['binary_sensor.zone4'].state = 'unavailable'
assert len(read()['zones']) == 13
assert next(z for z in read()['zones'] if z['anchor'] == 'binary_sensor.zone4')['state'] == 'unknown'
assert read('binary_sensor.zone4')['members'] == []
assert read('binary_sensor.zone4')['presence'] == 'unknown'
print("PASS: 13 zone memberships, with unauthorized/disabled anchors and unproved targets excluded")
