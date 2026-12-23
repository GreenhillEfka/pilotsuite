"""Stdio bridge: real adapter, private temp SQLite, synthetic HA authority only."""
import asyncio
import importlib.util
import json
from pathlib import Path
import sys

path=Path(__file__).resolve().parents[1]/'pilotsuite/tests/test_managed_scene_native_adapter.py'
spec=importlib.util.spec_from_file_location('ps_edited_scene_test_bridge',path)
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)


async def main():
    fixture=module.AdapterTest();fixture.setUp()
    leaf=fixture.live[fixture.entity];leaf.entity_id=fixture.entity;leaf.attributes={'supported_color_modes':['brightness']}
    fixture.options['hass'].services=module.Data(has_service=lambda domain,verb:domain=='light' and verb in {'turn_on','turn_off'})
    try:
        for line in sys.stdin:
            request=json.loads(line);method=request.pop('method')
            if method=='fixture_preview':
                reply={'anchor':fixture.anchor,'rows':[{'entity':fixture.entity,'name':'Schreibtisch','state':{'state':'off'}}],
                       'excluded':0,'managed_edited_save':{'schema':'pilotsuite/managed-scene-edited-save/1',
                           'authorized':True,'anchor':fixture.anchor,'actor':fixture.actor.id}}
            elif method=='managed_scene_edited_prepare':reply=await fixture.adapter.prepare_edited(fixture.conn,**request)
            elif method=='managed_scene_edited_confirm':reply=await fixture.adapter.confirm(fixture.conn,edited=True,**request)
            elif method=='managed_scene_status':reply=await fixture.adapter.read_status(fixture.conn,**request)
            elif method=='fixture_register':
                records=fixture.store.list();record=records[-1];entity='scene.fixture_'+record.uid[-8:]
                fixture.registry[entity]=module.Data(disabled=False,unique_id=record.uid,platform='pilotsuite_single_action')
                fixture.registry_uid[('scene','pilotsuite_single_action',record.uid)]=entity
                fixture.live[entity]=module.Data(state='unknown',attributes={})
                reply={'off':leaf.state=='off','records':len(records),'stored':record.targets['desk_reg']['state']}
            elif method=='fixture_load':
                [record]=fixture.store.list()
                entity=fixture.registry_uid[('scene','pilotsuite_single_action',record.uid)]
                assert entity in fixture.live and fixture.registry[entity].unique_id==record.uid
                fixture.loaded_record=record  # synthetic exact runtime record, not registry-only availability
                reply={'loaded':True,'off':leaf.state=='off'}
            elif method=='fixture_store':
                reply={'off':leaf.state=='off','states':[record.targets['desk_reg']['state'] for record in fixture.store.list()]}
            else:raise ValueError('unexpected fixture operation')
            print(json.dumps(reply),flush=True)
    finally:fixture.doCleanups()


asyncio.run(main())
