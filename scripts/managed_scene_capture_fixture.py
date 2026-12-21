"""Loopback-free stdio bridge for WebKit and the real staged Python adapter."""
import asyncio
import importlib.util
import json
from pathlib import Path
import sys

tests=Path(__file__).resolve().parents[1]/"pilotsuite/tests/test_managed_scene_native_adapter.py"
spec=importlib.util.spec_from_file_location("ps_managed_native_test_bridge",tests)
fixture_module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixture_module)


async def main():
    fixture=fixture_module.AdapterTest()
    fixture.setUp()
    try:
        for line in sys.stdin:
            message=json.loads(line)
            method=message.pop("method")
            if method=="fixture_preview":
                reply={"anchor":fixture.anchor,"rows":[{"entity":fixture.entity,"name":"Schreibtisch",
                    "state":{"state":"off"}}],"excluded":0,"writable":False}
            elif method=="managed_scene_prepare":
                reply=await fixture.adapter.prepare(fixture.conn,**message)
            elif method=="managed_scene_confirm":
                reply=await fixture.adapter.confirm(fixture.conn,**message)
            elif method=="managed_scene_status":
                reply=await fixture.adapter.read_status(fixture.conn,**message)
            elif method=="fixture_register":
                record,=fixture.store.list()
                entity="scene.fixture"
                fixture.registry[entity]=fixture_module.Data(disabled=False,unique_id=record.uid,
                                                               platform="pilotsuite_single_action")
                fixture.registry_uid[("scene","pilotsuite_single_action",record.uid)]=entity
                fixture.live[entity]=fixture_module.Data(state="unknown",attributes={})
                reply={"off":fixture.live[fixture.entity].state=="off",
                       "stored":record.targets["desk_reg"]["state"]}
            else:
                raise ValueError("unexpected fixture request")
            print(json.dumps(reply),flush=True)
    finally:
        fixture.doCleanups()


asyncio.run(main())
