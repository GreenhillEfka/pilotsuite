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

import yaml

ROOT = Path(__file__).resolve().parents[2]


def bundle(tmp):
    config = yaml.safe_load((ROOT/"config.yaml").read_text())
    assert config["slug"] == "pilotsuite" and config["ingress"] and config["ingress_port"] == 8099
    assert not any(config.get(k) for k in ("ports", "auth_api", "hassio_api", "homeassistant_api", "host_network"))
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
    assert rt.VERSION == config["version"] == "0.1.0-alpha.146"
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
        for match in re.findall(r'(?:from |src=|href=)["\x27]\./([^"\x27]+)["\x27]', response.body.decode()):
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
        areas.append(area)
        add("binary_sensor.p"+str(i),["habitus_zone",tag],tag,"on" if i%2 else "off",device_class="occupancy")
        add(area["temperature_entity_id"],[tag],tag,str(i),device_class="temperature",unit_of_measurement="°C")
        if i < 10:
            area["humidity_entity_id"] = "sensor.h"+str(i)
            add(area["humidity_entity_id"],[tag],tag,str(40+i),device_class="humidity",unit_of_measurement="%")
    add("media_player.portable",["z00","z01"],"z00","playing",friendly_name="Tragbarer Testlautsprecher")
    add("sensor.unrelated",[],None,"OMIT_ME")
    return dict(labels=labels, areas=areas, entities=entities, states=states, devices=[])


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
const make=tag=>{
  const e=doc.createElement(tag),events=new EventTarget();
  e.addEventListener=events.addEventListener.bind(events);e.dispatchEvent=events.dispatchEvent.bind(events);
  doc.body.append(e);return e;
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
const bindings=input.zones.map(z=>{
  const pane=composeSelectedStockZonePane(doc,z.input,{plan,stockSnapshotText:m=>m.state});
  assert.equal(pane.device_content_status,'included');
  return pane.appView.zoneViews[0].projection.area_measurements.bindings;
});
assert.equal(bindings.filter(b=>b.temperature.report_status==='reported').length,13);
assert.equal(bindings.filter(b=>b.relative_humidity.report_status==='reported').length,10);
assert.equal(bindings.filter(b=>b.relative_humidity.configuration_status==='not_configured').length,3);
for(const i of [0,1,0]){
  picker.value=picker.children[i].value;picker.dispatchEvent(new Event('change'));
  assert.ok(status.textContent.includes('Raum 0'+i),status.textContent);
  assert.match(root.textContent,/Tragbarer Testlautsprecher/);
  assert.match(root.textContent,/0 °C/);
  assert.doesNotMatch(root.textContent,/OMIT_ME/);
}
app.stop();
console.log('PASS synthetic Python to packaged UI — 13 zones, 13 T, 10 RH, 3 unset, 1 shared player, A-B-A');
"""
    subprocess.run(["node", "--input-type=module", "-e", program, str(tmp)], check=True,
                   cwd=ROOT, input=json.dumps(data).encode())


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as temp:
        check(Path(temp))
