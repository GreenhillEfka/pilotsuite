"""Reproducible, offline package closure and simulated server-to-UI smoke.

From the pilotsuite/ directory run python3 -B tests/new_domain/check_ha_bundle.py.
This never binds a port, starts a browser or reads a real HA configuration.
"""
from pathlib import Path
from hashlib import sha256
import ast
import json
import re
import shutil
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parents[2]

# Byte pins of the four reviewed HuBMAP files in web/app-panel. Only these
# data files are copied to the flat App asset root, without a second renderer.
ANATOMY = {
    "brain-anatomy-vertices-v1.bin": (
        621456, "749f588dab9b974fb14cdf76f29dd07b684c7f23d1096719194ef1866aed0d4b",
        "application/octet-stream"),
    "brain-anatomy-indices-v1.bin": (
        618168, "b7ae8e0c05e43c7ce2118315cbc445e38ec66bd1a7b7e28d0469ce58fe4d850d",
        "application/octet-stream"),
    "brain-anatomy-segments-v1.json": (
        2692, "ceedc98fc666f9a9ea5bb1aa06cb33e4d25ab83fdf8e68f3e071806c0a07cd96",
        "application/json; charset=utf-8"),
    "brain-anatomy-attribution-v1.txt": (
        1580, "23234ed93c5a7cb69a5fbceb537137831dec55f8a97bf16b58c623885ae07a4d",
        "text/plain; charset=utf-8"),
}


def check_brain_assets(assets, copied):
    web = ROOT / "pilotsuite/web"
    assert {p for p in copied if web/"app-panel" in p.parents} == {
        web/"app-panel"/name for name in ANATOMY}
    for name, (size, digest, mime) in ANATOMY.items():
        response = assets["/" + name]
        assert response.content_type == mime, name
        assert len(response.body) == size and sha256(response.body).hexdigest() == digest, name
        assert response.body == (web/"app-panel"/name).read_bytes(), name
    for name in ("brain-atlas.mjs", "brain-orbit.mjs", "start.js"):
        assert web/name in copied and assets["/" + name].content_type == "text/javascript; charset=utf-8", name


def bundle(tmp):
    import yaml
    config = yaml.safe_load((ROOT/"config.yaml").read_text())
    assert config["slug"] == "pilotsuite" and config["ingress"] and config["ingress_port"] == 8099
    assert config["homeassistant_api"] is True and config["panel_admin"] is True
    assert not any(config.get(k) for k in ("ports", "auth_api", "hassio_api", "host_network"))
    # Verify both the build-stage boundary and the exact offline model input.
    expected_transfers = (
        'COPY --from=ollama_cpu /usr/bin/ollama /usr/bin/ollama',
        'COPY --from=ollama_cpu /styx/glibc/ /opt/styx/glibc/',
        'COPY --from=ollama_cpu /styx/glibc/ld-linux-x86-64.so.2 /lib64/ld-linux-x86-64.so.2',
        'COPY --from=ollama_cpu /styx/lib/ /usr/lib/ollama/',
        'COPY --from=ollama_cpu /styx/notice/ /opt/styx/notice/',
        'COPY --from=styx_weights /opt/ollama-models/ /opt/ollama-models/',
    )
    model_files = {
        "model-bundle/fetch.py",
        "model-bundle/manifests/qwen3/4b-instruct-2507-q4_K_M",
    }
    transfers = []
    copied = set()
    for line in (ROOT/"Dockerfile").read_text().replace("\\\n", " ").splitlines():
        if not line.startswith("COPY "):
            continue
        if line.startswith("COPY --from="):
            transfers.append(line)
            continue
        _, *names, dest = line.split()
        if dest.startswith("/model-bundle/"):
            assert names == [dest[1:]] and names[0] in model_files
            src = ROOT/names[0]
            assert src.is_file() and not src.is_symlink() and src not in copied
            copied.add(src)
            continue
        assert dest.startswith("/opt/pilotsuite/") and ".." not in Path(dest).parts
        for name in names:
            src = ROOT/name
            assert src.is_file() and not src.is_symlink() and "tests" not in src.parts
            out = tmp/dest.removeprefix("/opt/pilotsuite/")
            if dest.endswith("/"):
                out = out/src.name
            out.parent.mkdir(exist_ok=True, parents=True)
            assert src not in copied and not out.exists()
            copied.add(src)
            shutil.copyfile(src, out)
            assert src.read_bytes() == out.read_bytes()
    assert tuple(transfers) == expected_transfers
    assert {ROOT/f for f in model_files} <= copied
    inventory = ast.parse((ROOT/"model-bundle/fetch.py").read_text())
    manifests, = [ast.literal_eval(node.value) for node in inventory.body
                  if isinstance(node, ast.Assign) and [t.id for t in node.targets] == ["MANIFESTS"]]
    tag = "4b-instruct-2507-q4_K_M"
    digest = "0edcdef34593eac1aa2be9c7d06c432dcf81945adca5eca2f27662c18f168ba0"
    assert manifests == {("qwen3", tag): digest}
    manifest = (ROOT/"model-bundle/manifests/qwen3"/tag).read_bytes()
    assert sha256(manifest).hexdigest() == digest
    sys.path.insert(0, str(tmp))
    from pilotsuite import VERSION, bundled_ollama, stable_presentation_publisher
    from pilotsuite.core.settings import Settings
    assert VERSION == config["version"] and Settings is not None
    assert bundled_ollama.PREFERRED_OFFLINE_MODEL == "qwen3:" + tag
    assert not stable_presentation_publisher.PUBLISHER_READY
    assert tmp in Path(bundled_ollama.__file__).parents
    assert tmp in Path(stable_presentation_publisher.__file__).parents

    import pilotsuite_runtime as rt
    assert Path(rt.__file__).parent == tmp
    assets = rt.load_assets()
    assert len(assets) == len(rt.ASSET_FILES) + 1
    assert {p.name for p in (tmp/"web").iterdir()} == set(rt.ASSET_FILES)
    assert assets["/"] == assets["/index.html"]
    check_brain_assets(assets, copied)
    assert rt.VERSION == config["version"] == "0.1.0-alpha.203"
    assert rt.VERSION in config["breaking_versions"]
    assert ('name="application-version" content="'+rt.VERSION+'"').encode() in assets["/"].body
    for status in (rt.HEALTH, rt.READINESS):
        data = json.loads(status.body)
        assert data["version"] == rt.VERSION and data["data_readiness"] == "unknown"
    assert ('ARG BUILD_VERSION="'+rt.VERSION+'"') in (ROOT/"Dockerfile").read_text()
    assert all(value.endswith("?") if type(value) is str else value[0].endswith("?")
               for key,value in config["schema"].items() if key not in config["options"])
    for name in ("de", "en"):
        tr = yaml.safe_load((ROOT/"translations"/(name+".yaml")).read_text())
        assert set(tr["configuration"]) == set(config["schema"])
    context = {line[1:] for line in (ROOT/".dockerignore").read_text().splitlines()
               if line.startswith("!") and not line.endswith("/")}
    assert context == {"Dockerfile"} | {f.relative_to(ROOT).as_posix() for f in copied}
    print("Release identity",rt.VERSION,"direct reader, explicit upgrade, translations and build context OK")
    for path, response in assets.items():
        assert response.status == 200 and response.body
        if path[1:] in ANATOMY:
            continue  # These four files are checked byte-for-byte above.
        for match in re.findall(r'(?:from |src=|href=|import\(\s*|new URL\(\s*)["\x27]\./([^"\x27]+)["\x27]', response.body.decode()):
            assert "/" + match in assets, (path, match)
    print("Dockerfile COPY files",len(copied),"web assets",len(rt.ASSET_FILES),"no fixture in package",flush=True)


def household():
    labels = [{"label_id":"habitus_zone","name":"Auswahl"}]
    areas, entities, states = [], [], []
    def add(eid, zone_labels, area_id, value, **attributes):
        entities.append({"entity_id":eid,"id":f"{len(entities)+1:032x}","labels":zone_labels,
            "area_id":area_id,"disabled_by":None,"hidden_by":None})
        states.append({"entity_id":eid,"state":value,"attributes":attributes})
    for i in range(13):
        tag = f"z{i:02}"
        labels.append({"label_id":tag,"name":f"Raum {i:02}"})
        area = {"area_id":tag,"temperature_entity_id":"sensor.t"+str(i),"humidity_entity_id":None}
        area["labels"] = [tag]
        areas.append(area)
        for j in range(1+i%8):
            areas.append({"area_id":f"child_{i}_{j}","labels":[tag]})
        add("binary_sensor.p"+str(i),["habitus_zone",tag,"extra","common"],tag,"on" if i%2 else "off",device_class="occupancy")
        add(area["temperature_entity_id"],[tag],tag,str(i),device_class="temperature",unit_of_measurement="°C")
        if i < 10:
            area["humidity_entity_id"] = "sensor.h"+str(i)
            add(area["humidity_entity_id"],[tag],tag,str(40+i),device_class="humidity",unit_of_measurement="%")
    add("media_player.portable",["z00","z01"],"z00","playing",friendly_name="Tragbarer Testlautsprecher")
    add("sensor.lux",["z00"],"z00","42",device_class="illuminance",unit_of_measurement="lx",
        friendly_name="Helligkeit am Fenster zur Terrasse im Wohnzimmer")
    add("scene.evening",["z00"],"z00","2026-03-01T10:00:00Z",friendly_name="Abendbeleuchtung im Wohn- und Essbereich",
        entity_id=["light.wall","sensor.t0"])
    add("light.wall",["z00"],"z00","on",brightness=1,friendly_name="Wand")
    add("automation.evening",["z00"],"z00","on",id="a1",friendly_name="Abendlicht")
    # Native HA script identity and consistent native counter. The direct
    # App deliberately refuses to infer script activity from a domain name.
    add("script.finish",["z00"],"z00","off",friendly_name="Abschluss",current=0)
    entities[-1]["platform"] = "script"
    add("sensor.unrelated",[],None,"OMIT_ME")
    player, = [e for e in entities if e["entity_id"]=="media_player.portable"]
    player.update(device_id="portable",labels=["z00"])
    return dict(labels=labels, areas=areas, entities=entities, states=states,
                devices=[dict(id="portable",name="Portable",labels=["z00","z01"],area_id="z00")])


def program_case(case):
    from brain_layout import SHAPES
    case.client.home=household()
    case.client.rules["automation.evening"]={
        "id":"a1","triggers":[{"trigger":"numeric_state","entity_id":"sensor.t0","above":0}],
        "conditions":[{"condition":"state","entity_id":"light.wall","state":"on"}],
        "actions":[{"action":"scene.turn_on","target":{"entity_id":"scene.evening"}},
                   {"action":"script.finish"}]}
    data=case.request("/snapshot")
    assert data["status"]=="supplied" and not case.client.writes
    by_label={row["labels"][1]:"ha-zone-"+row["id"] for row in data["rows"]["entities"]
              if row["entity_id"].startswith("binary_sensor.p")}
    choices=[{"zone_id":by_label[f"z{i:02}"],"label_id":f"z{i:02}","shape_id":s}
             for i,s in enumerate(sorted(SHAPES))]
    assert data["slots"] == choices and data["layout_overflow"] == []
    saved = case.request("/layout",dict(ref=data["layout_ref"],slots=choices))
    assert saved["status"] == "saved" and saved["layout_ref"] != data["layout_ref"]
    data=case.request("/snapshot")
    assert data["slots"]==choices and not case.client.writes
    return data


def check(tmp):
    bundle(tmp)
    from unittest.mock import patch
    from test_ha_user_data import DataTests, USER
    case = DataTests()
    case.setUp()
    try:
        with patch("test_ha_user_data.sample", side_effect=household):
            case.app.finish(USER,"/api/hassio_ingress/fictitious",case.begin())
            data = case.app.snapshot(USER)
            assert "OMIT_ME" not in json.dumps(data)
            assert not data["slots"]
            from brain_layout import SHAPES
            by_label = {row["labels"][1]:"ha-zone-"+row["id"] for row in data["rows"]["entities"]
                        if row["entity_id"].startswith("binary_sensor.p")}
            choices = [{"zone_id":by_label[f"z{i:02}"],"label_id":f"z{i:02}","shape_id":s}
                       for i,s in enumerate(sorted(SHAPES))]
            case.app.save_layout(USER, {"ref":data["layout_ref"],"slots":choices})
            data = case.app.snapshot(USER)
            assert data["slots"] == choices
    finally:
        case.doCleanups()
    from test_app_access import AppAccess
    active=AppAccess()
    active.setUp()
    try:
        direct=program_case(active)
        # Legacy narrowing and the installed projection must agree on every
        # original field. Installed Brain labels are additional, independently
        # expected direct-source metadata in this exact synthetic household:
        # zone anchors are not member targets; the portable device has two
        # direct labels, its sole entity only z00. No arbitrary fields allowed.
        from copy import deepcopy
        expected = deepcopy(data["rows"])
        raw = household()
        names = {row["label_id"]: row["name"] for row in raw["labels"]}
        direct_labels = {row["entity_id"]: row["labels"] for row in raw["entities"]}
        for row in expected["entities"]:
            assert "brain_labels" not in row
            labels = direct_labels[row["entity_id"]]
            if "habitus_zone" not in labels:
                row["brain_labels"] = [dict(label_id=tag, name=names[tag]) for tag in labels]
        assert [row["id"] for row in expected["devices"]] == ["portable"]
        device, = expected["devices"]
        assert "brain_labels" not in device
        device["brain_labels"] = [
            dict(label_id="z00", name="Raum 00"), dict(label_id="z01", name="Raum 01")]
        for key in ("entities","states","labels","areas","devices"):
            assert direct["rows"][key] == expected[key], key
        assert "OMIT_ME" not in json.dumps(direct)
        data=direct
    finally:
        active.doCleanups()
    program = r"""
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {makeStockPresentationDocument} from './tests/new_domain/independent-selected-stock-apprequests.test.mjs';
const web=pathToFileURL(process.argv[1]+'/web/').href;
const {startHaPresentation,designFor}=await import(web+'ha-presentation.mjs');
const {prepareHaZones}=await import(web+'ha-zone-data.mjs');
const {composeSelectedStockZonePane}=await import(web+'stock-selected-zone-pane.mjs');
const {default:{plan}}=await import(web+'native-habitus-layout.js');
const supplied=JSON.parse(readFileSync(0,'utf8'));
const doc=makeStockPresentationDocument();
const createElement=doc.createElement.bind(doc);
// The real house report pager binds listeners on freshly created children,
// not just the supplied root/form/picker. Keep ordinary real EventTarget
// dispatch in the offline document rather than suppressing those handlers.
doc.createElement=tag=>{
  const e=createElement(tag),events=new EventTarget();
  e.addEventListener=events.addEventListener.bind(events);
  e.removeEventListener=events.removeEventListener.bind(events);
  e.dispatchEvent=events.dispatchEvent.bind(events);return e;
};
const make=tag=>{
  const e=doc.createElement(tag);doc.body.append(e);return e;
};
doc.addEventListener=()=>{};doc.activeElement=doc.body;
const root=make('main'),status=make('p'),picker=make('select');
const app=startHaPresentation({root,status,picker,plan,connect:make('form'),refresh:make('button'),
  disconnect:make('button'),request:async path=>{assert.equal(path,'./snapshot');return supplied;}});
await app.ready;
assert.equal(root.hidden,false,status.textContent);
assert.equal(picker.children.length,13);
const input=prepareHaZones(supplied.rows,'synthetic',supplied.marker);
assert.equal(designFor(input),null);
input.slots=supplied.slots;
assert.equal(designFor(input).zones.length,13);
assert.equal(status.textContent.includes("13 von 13"),true);
const {projectBrainScene}=await import(web+'brain-scene-bridge.mjs');
const {prepareBrainScene3D}=await import(web+'brain-scene-renderer.mjs');
const layout=designFor(input,true);
const bindings=input.zones.map(z=>{
  const pane=composeSelectedStockZonePane(doc,z.input,{plan,stockSnapshotText:m=>m.state});
  assert.equal(pane.device_content_status,'included');
  if(z.scope.tag==='z00'){
    const inventory=pane.appView.nativeInventories.entries[0].result;
    const one={...layout,zones:layout.zones.filter(r=>r.scope.zone_id===z.scope.zone_id)};
    const scene=projectBrainScene(pane.appView,one);
    const prepared=prepareBrainScene3D(scene);
    const zone=prepared.slots.find(s=>s.binding).binding;
    assert.equal(zone.positions.length,z.input.deviceContent.entity_metadata.length);
    assert.equal(zone.edges.length,3);
    const relation=inventory.automations[0].rule_links[0];
    assert.strictEqual(relation.graphProjection,scene.zones[0].modules[0].ruleProjection);
    assert.strictEqual(zone.edges[0].graph,relation.graphProjection);
    assert.ok(zone.edges.every(e=>e.status==='configured'));
    assert.equal(inventory.scenes[0].native.native_id,'scene.evening');
    assert.equal(inventory.scripts[0].native.native_id,'script.finish');
    console.log('PASS installed App, exact graph in inventory and Brain, 3 configured edges, no action');
  }
  return pane.appView.zoneViews[0].projection.area_measurements.bindings;
});
assert.equal(bindings.filter(b=>b.temperature.report_status==='reported').length,13);
assert.equal(bindings.filter(b=>b.relative_humidity.report_status==='reported').length,10);
assert.equal(bindings.filter(b=>b.relative_humidity.configuration_status==='not_configured').length,3);
const walk=node=>[node,...node.children.flatMap(walk)];
const singleClass=(node,name)=>{
  const found=walk(node).filter(e=>e.className.split(' ').includes(name));
  assert.equal(found.length,1,name);return found[0];
};
for(const i of [0,1,0]){
  picker.value=picker.children[i].value;picker.dispatchEvent(new Event('change'));
  assert.ok(status.textContent.includes('Raum 0'+i),status.textContent);
  const local=singleClass(root,'ps-presentation-root__selected');
  const overview=singleClass(root,'ps-presentation-root__house');
  const scopes=new Set(walk(local).map(e=>e.getAttribute('data-zone-id')).filter(Boolean));
  assert.deepEqual([...scopes],[picker.value],'only the explicitly selected zone in the detail pane');
  assert.equal(walk(local).filter(e=>e.getAttribute('data-rule-id')==='automation.evening').length,i===0?1:0);
  assert.match(local.textContent,/Tragbarer Testlautsprecher/);
  assert.ok(local.textContent.includes(i+' °C'));
  assert.doesNotMatch(root.textContent,/OMIT_ME/);
  // The house overview intentionally retains all zone reports. Test foreign
  // rule absence in the actual selected pane, not in the entire app.
  assert.match(overview.textContent,/automation\.evening/);
  if(i===0)assert.match(local.textContent,/Regelpfad/);
  else assert.doesNotMatch(local.textContent,/automation\.evening/);
}
app.stop();
console.log('PASS synthetic Python to packaged UI — 13 zones, 13 T, 10 RH, 3 unset, 1 shared player, A-B-A');
"""
    subprocess.run(["node", "--input-type=module", "-e", program, str(tmp)], check=True,
                   cwd=ROOT, input=json.dumps(data).encode())


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        check(Path(temp))
