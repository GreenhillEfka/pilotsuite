"""Exercise the installed reader against the existing isolated, stock HA fixture.

Use the App Python here and the pinned disposable Core interpreter in the child.
The synthetic service identity is created inside that fixture. There is no
Supervisor, external route, household configuration or device service call.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"pilotsuite"))
import ha_gateway as gateway


def response(proc):
    for line in proc.stdout:
        if line.startswith("PILOTSUITE_PROTOCOL:"):
            return json.loads(line.partition(":")[2])
    raise RuntimeError("Disposable HA fixture closed before its reply")


def main():
    with tempfile.TemporaryDirectory() as temp:
        proc=subprocess.Popen([os.environ["HA_PROTOCOL_PYTHON"],"-B",str(ROOT/"scripts/app_direct_core_fixture.py")],
            stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,cwd=ROOT)
        try:
            seed=response(proc)
            assert seed["native_absent"] and type(seed["port"]) is int
            owner,eid=seed["owner"],seed["temperature"]
            with patch.object(gateway,"SOCKET",f'ws://127.0.0.1:{seed["port"]}/api/websocket'):
                app=gateway.InstalledApp({}, Path(temp),seed["token"])
                snap=app.snapshot(owner)
                assert {r["entity_id"] for r in snap["rows"]["entities"]}=={seed["anchor"],seed["light"],eid}
                catalog=app.workspace(owner,"fixture","/catalog",{})
                assert catalog["can_execute"] and catalog["entities"][eid]["state"]=="18.75"
                assert catalog["actions"]
                records=app.workspace(owner,"fixture","/records",{"entity_id":eid})
                assert [(r["value"],r["gap"]) for r in records["rows"]]==[
                    ("17.25",False),("unavailable",True),("18.75",False)]
                with gateway.channel(seed["token"]) as link:
                    app.events.subscribe(link)
                    assert app.events.summary()["connected"]
            proc.stdin.write('{"operation":"audit"}\n')
            proc.stdin.flush()
            audit=response(proc)
            assert audit["audit"]=={"services":0,"registry":0}
            assert all(audit[k] for k in ("native_absent","light_unchanged","temperature_unchanged","registry_unchanged"))
            print("PilotSuite App against stock Core: registry, zone, service catalog, Recorder gap, event ACK, no writes")
        finally:
            proc.stdin.close()
            try:
                proc.wait(timeout=25)
            except subprocess.TimeoutExpired:
                proc.terminate()
                proc.wait(timeout=10)
        assert proc.returncode==0


if __name__=="__main__":
    main()
