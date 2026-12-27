"""Isolated stock Core 2026.12.2 configured wait path, not Native or a browser.

Reuse the exact .12.3 fixture assertions but load only the stock Core
automation, light and timer components. No Companion registration or Recorder
query. The only service calls are the existing inert reset/rule targets.
"""
import ast
import asyncio
from collections.abc import Mapping
from importlib.metadata import version
import json
from pathlib import Path
import sys
import tempfile

from homeassistant import config_entries, loader, setup
from homeassistant.auth import auth_manager_from_config
from homeassistant.auth.const import GROUP_ID_ADMIN
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.components.automation.entity import AutomationEntity
from homeassistant.components.light import LightEntity, DATA_COMPONENT as LIGHT_COMPONENT, ColorMode
from homeassistant.components.trace.util import async_get_trace, async_list_traces
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import HomeAssistant, Context, CoreState, callback
from homeassistant.helpers import area_registry, entity_registry, label_registry

ROOT=Path(__file__).resolve().parents[1]
DOMAIN='pilotsuite_single_action'
PACKAGE='custom_components.'+DOMAIN
PRODUCT_NAMES={'','automation_yaml','binding_peer','brain_provenance','brain_topology',
               'decision_revalidation','ledger','lux_proof','native_workspace_entry','parameters','percent_proof'}
ANCHOR='binary_sensor.anchor'
MOTION='binary_sensor.chain_fixture'
GUARD='binary_sensor.wait_guard_fixture'
GATE='binary_sensor.wait_gate_fixture'
RULE='automation.chain_fixture'
TIMER='timer.chain_fixture'
LIGHT='light.chain_fixture'
RESET=(('light','turn_off',LIGHT),('timer','cancel',TIMER))
EXPECTED_CALLS=RESET+(('timer','start',TIMER),('light','turn_on',LIGHT))+RESET+RESET


def require_opt_in():
    if sys.flags.optimize!=0 or sys.argv[1:]!=['--configured-wait-core2'] or version('homeassistant')!='2026.12.2':
        raise RuntimeError('exact unoptimized Core 2026.12.2 opt-in required')


def fixture_config():
    return {'light':{},'timer':{'chain_fixture':{'duration':'00:22:00'}},
            'automation':[{'id':'chain_fixture','alias':'Chain Fixture',
                'triggers':[{'trigger':'state','entity_id':MOTION,'to':'on'}],
                'actions':[{'wait_template':"{{ is_state('binary_sensor.wait_gate_fixture', 'on') }}",
                            'timeout':'00:00:10','continue_on_timeout':False},
                           {'action':'timer.start','target':{'entity_id':TIMER}},
                           {'action':'light.turn_on','target':{'entity_id':LIGHT}}],
                'conditions':[{'condition':'state','entity_id':GUARD,'state':'on'}]}]}


def fixture_helpers():
    # The existing driver runs main at import. Reuse its exact class/function
    # definitions rather than importing or copying the broader .12.3 fixture.
    path=ROOT/'scripts/test_disposable_ha_active_path.py'
    nodes=[node for node in ast.parse(path.read_text()).body
           if (isinstance(node,ast.ClassDef) and node.name=='InertLight')
           or (isinstance(node,ast.AsyncFunctionDef) and node.name=='run_configured_wait_core_fixture')]
    assert [node.name for node in nodes]==['InertLight','run_configured_wait_core_fixture']
    scope=dict(globals())
    exec(compile(ast.Module(body=nodes,type_ignores=[]),str(path),'exec'),scope)
    return scope['InertLight'],scope['run_configured_wait_core_fixture']


def product_sources_current():
    package_path=ROOT/'custom_components'/DOMAIN
    loaded={key.removeprefix(PACKAGE).removeprefix('.'):module
            for key,module in sys.modules.items() if key==PACKAGE or key.startswith(PACKAGE+'.')}
    assert set(loaded)==PRODUCT_NAMES
    for name,module in loaded.items():
        expected=package_path/(name+'.py' if name else '__init__.py')
        assert Path(module.__file__).resolve()==expected.resolve()
    # Source-only gate check: never load native.py or register its routes.
    nodes=ast.parse((package_path/'native.py').read_text()).body
    rows=[node.value for node in nodes if isinstance(node,ast.Assign)
          and any(isinstance(target,ast.Name) and target.id=='OVERVIEW_ACTIVE_PATHS_READY' for target in node.targets)]
    assert len(rows)==1 and isinstance(rows[0],ast.Constant) and rows[0].value is False
    assert not any(key=='aiohasupervisor' or key.startswith('aiohasupervisor.') for key in sys.modules)


def service_row(data):
    # Stock Core emits these exact three fields before service execution.
    # A configured action normalizes its target to a singleton list; the
    # existing explicit reset passes the entity as a literal string.
    if not isinstance(data,Mapping) or set(data)!={'domain','service','service_data'}:return None
    values=data['service_data']
    if not isinstance(values,Mapping) or set(values)!={'entity_id'}:return None
    entity=values['entity_id']
    if type(entity) is list and len(entity)==1:entity=entity[0]
    if type(entity) is not str:return None
    row=(data['domain'],data['service'],entity)
    return row if row in EXPECTED_CALLS else None


async def run():
    require_opt_in()
    sys.path.insert(0,str(ROOT))
    # Resolve the full narrow projector import closure before creating Core.
    # brain_topology and automation_yaml are otherwise lazy timeout imports.
    from custom_components.pilotsuite_single_action import brain_provenance,brain_topology,automation_yaml,parameters
    assert callable(brain_provenance.retained_literal_condition_review)
    assert callable(brain_topology._configured_conditional_wait) and callable(automation_yaml.revision)
    product_sources_current()
    InertLight,exercise=fixture_helpers()
    config=fixture_config()
    with tempfile.TemporaryDirectory(prefix='ps-configured-wait-core2-') as directory:
        Path(directory,'.storage').mkdir()
        hass=HomeAssistant(directory)
        calls=[]
        @callback
        def observe(event):
            if len(calls)<len(EXPECTED_CALLS)+1:calls.append(service_row(event.data))
        # Observe the whole owned Core lifetime (before any setup/start and
        # through actual shutdown), not just the five-stage exercise.
        remove=hass.bus.async_listen(EVENT_CALL_SERVICE,observe)
        try:
            loader.async_setup(hass);hass.config.skip_pip=True
            hass.config_entries=config_entries.ConfigEntries(hass,config)
            assert await async_load_base_functionality(hass)
            hass.auth=await auth_manager_from_config(hass,[],[])
            await hass.auth.async_create_user('Fixture owner',group_ids=[GROUP_ID_ADMIN])
            admin=await hass.auth.async_create_user('Scoped test admin',group_ids=[GROUP_ID_ADMIN])
            assert admin.is_admin and not admin.is_owner
            for domain in ('light','timer','automation'):
                assert await setup.async_setup_component(hass,domain,config)
            await hass.data[LIGHT_COMPONENT].async_add_entities([InertLight()])
            reg=entity_registry.async_get(hass);labels=label_registry.async_get(hass)
            top=labels.async_create('Habitus Zone').label_id;tag=labels.async_create('Fixture Local Zone').label_id
            area=area_registry.async_get(hass).async_create('Fixture area',labels={tag})
            for key in (ANCHOR,MOTION,GUARD,GATE):
                name=key.split('.',1)[1]
                row=reg.async_get_or_create('binary_sensor','proof_test',name,suggested_object_id=name)
                assert row.entity_id==key
                reg.async_update_entity(key,area_id=area.id,labels={top,tag} if key==ANCHOR else {tag})
                attrs={ANCHOR:{'device_class':'occupancy'},
                       MOTION:{'device_class':'motion','friendly_name':'Fixture wait trigger'},
                       GUARD:{'friendly_name':'Fixture wait guard'},GATE:{'friendly_name':'Fixture wait gate'}}[key]
                hass.states.async_set(key,'off',attrs)
            for key in (RULE,TIMER,LIGHT):
                row=reg.async_get(key);assert row is not None
                loaded=parameters.native_component(hass,row.domain).get_entity(key)
                assert loaded is not None and loaded.hass is hass and loaded.entity_id==key and loaded.registry_entry is row
                reg.async_update_entity(key,area_id=area.id,labels={tag})
            active=parameters.native_component(hass,'automation').get_entity(RULE)
            assert type(active) is AutomationEntity and active.unique_id=='chain_fixture'
            assert active.raw_config==fixture_config()['automation'][0]
            assert all(admin.permissions.check_entity(key,'read') for key in (ANCHOR,MOTION,GUARD,GATE,RULE,TIMER,LIGHT))
            await hass.async_start();await hass.async_block_till_done()
            assert hass.http is None and not {'frontend','http','websocket_api','recorder','hassio',DOMAIN}&set(hass.config.components)
            assert DOMAIN not in hass.data
            product_sources_current()
            async def call_fixture(domain,action,entity):
                assert (domain,action,entity) in RESET
                await hass.services.async_call(domain,action,{'entity_id':entity},blocking=True,context=Context())
                await hass.async_block_till_done()
            result=await exercise(hass,admin,ANCHOR,MOTION,GUARD,GATE,TIMER,LIGHT,call_fixture)
            await hass.async_block_till_done()
            assert tuple(calls)==EXPECTED_CALLS
            assert DOMAIN not in hass.data and hass.http is None
            assert not {'frontend','http','websocket_api','recorder','hassio',DOMAIN}&set(hass.config.components)
            product_sources_current()
        finally:
            try:await hass.async_stop()
            finally:remove()
        assert hass.state is CoreState.stopped and type(hass.exit_code) is int and hass.exit_code==0
        assert tuple(calls)==EXPECTED_CALLS
    print('PILOTSUITE_CONFIGURED_WAIT_CORE2:'+json.dumps({'version':'2026.12.2','stages':result,
        'service_calls':len(calls),'overview_gate_source_false':True,'native_registered':False,'browser':False}),flush=True)


if __name__=='__main__':
    require_opt_in()
    asyncio.run(asyncio.wait_for(run(),60))
