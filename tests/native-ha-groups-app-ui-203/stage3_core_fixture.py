"""Fresh standalone genuine Core/HA frontend with artificial groups only.

Test fixture setup happens before the monitored window. No existing Core,
house configuration or production address can be used. Credentials only on
private child pipes. Uses native Core config flows for fictional setup.
"""
import asyncio
from copy import deepcopy
from importlib.metadata import version
import json
from pathlib import Path
from secrets import token_urlsafe
import socket
import sys
import tempfile

from n10_core_diagnostic import core as witness
witness.mark('imports')
try:
    from homeassistant import loader, config_entries, bootstrap, core_config, requirements
    from homeassistant.auth.const import GROUP_ID_ADMIN
    from homeassistant.config_entries import SIGNAL_CONFIG_ENTRY_CHANGED
    from homeassistant.components import frontend
    from homeassistant.components.network import network
    from homeassistant.const import __version__, EVENT_CALL_SERVICE, EVENT_STATE_CHANGED
    from homeassistant.core import HomeAssistant, callback
    from homeassistant.data_entry_flow import FlowResultType
    from homeassistant.helpers import area_registry as ar, entity_registry as er, label_registry as lr
    from homeassistant.helpers.dispatcher import async_dispatcher_connect

    from stage3_isolation import isolated
    from homeassistant.setup import async_setup_component
    from native_bootstrap_witness import observed_bootstrap
    from native_group_fixture_schema import fixture_group_inputs,verify_pinned_group_schema
    from native_frontend_asset_proof import frontend_asset_hashes
except BaseException as exc:
    witness.fail(exc)
    raise

SLUG="fixture_ps_group_ui"
MOTION={"device_class":"motion"}
LUX={"device_class":"illuminance","unit_of_measurement":"lx","state_class":"measurement"}
TEMP={"device_class":"temperature","unit_of_measurement":"°C","state_class":"measurement"}
RH={"device_class":"humidity","unit_of_measurement":"%","state_class":"measurement"}


def send(data):
    print("STAGE3_CORE:"+json.dumps(data,ensure_ascii=True,default=str),flush=True)


async def native_group(hass,registry,kind,title,leaves,*,role,**options):
    witness.mark("group_schema_plan",role)
    verify_pinned_group_schema(Path(bootstrap.__file__).resolve().parent/"components/group/config_flow.py")
    member_ids=[leaf.entity_id for leaf in leaves]
    create,configure,expected=fixture_group_inputs(kind,title,member_ids,options)
    def member_identity():
        found=[]
        for leaf in leaves:
            row=registry.async_get(leaf.entity_id)
            assert row is not None and row.id==leaf.id and row.hidden_by is None and row.disabled_by is None
            found.append((row.id,row.entity_id,row.area_id,tuple(sorted(row.labels)),row.hidden_by,row.disabled_by))
        return found
    original_members=member_identity()
    witness.mark("group_flow_menu")
    before={entry.entry_id for entry in hass.config_entries.async_entries("group")}
    flow=await hass.config_entries.flow.async_init("group",context={"source":config_entries.SOURCE_USER})
    assert flow["type"] is FlowResultType.MENU
    witness.mark("group_flow_form")
    flow=await hass.config_entries.flow.async_configure(flow["flow_id"],{"next_step_id":kind})
    assert flow["type"] is FlowResultType.FORM and flow["step_id"]==kind
    witness.mark("group_flow_submit")
    result=await hass.config_entries.flow.async_configure(flow["flow_id"],create)
    assert result["type"] is FlowResultType.CREATE_ENTRY
    assert result["data"]=={} and result["title"]==title and result["options"]=={"group_type":kind,**create}
    assert not any(f["flow_id"]==flow["flow_id"] for f in hass.config_entries.flow.async_progress())
    witness.mark("group_entry_loaded")
    await hass.async_block_till_done()
    entries=[entry for entry in hass.config_entries.async_entries("group") if entry.entry_id not in before]
    assert len(entries)==1
    entry=entries[0];assert entry.state is config_entries.ConfigEntryState.LOADED
    rows=er.async_entries_for_config_entry(registry,entry.entry_id)
    assert len(rows)==1 and rows[0].unique_id==entry.entry_id and rows[0].platform=="group"
    row=rows[0];identity=(entry.entry_id,row.id,row.entity_id,row.unique_id,row.config_entry_id)
    assert row.config_entry_id==entry.entry_id and hass.states.get(row.entity_id) is not None
    assert entry.options=={"group_type":kind,**create}
    assert member_identity()==original_members
    if configure is not None:
        # Only artificial fixture preparation, before snapshot/event monitoring.
        # Native create does not expose ignore_non_numeric; native Options does.
        # All members are newly seeded and visible, so the native hide_members
        # false callback must be a no-op on their visibility/registry identity.
        witness.mark("group_options_form")
        opt=await hass.config_entries.options.async_init(entry.entry_id)
        assert opt["type"] is FlowResultType.FORM and opt["step_id"]==kind and not opt.get("errors")
        witness.mark("group_options_submit")
        done=await hass.config_entries.options.async_configure(opt["flow_id"],user_input=configure)
        assert done["type"] is FlowResultType.CREATE_ENTRY and done["data"]==expected
        witness.mark("group_options_reload")
        await hass.async_block_till_done()
        witness.mark("group_options_readback")
        entry=hass.config_entries.async_get_entry(identity[0]);assert entry is not None and entry.state is config_entries.ConfigEntryState.LOADED
        rows=er.async_entries_for_config_entry(registry,entry.entry_id);assert len(rows)==1
        row=rows[0]
        assert (entry.entry_id,row.id,row.entity_id,row.unique_id,row.config_entry_id)==identity
        assert not any(f["flow_id"]==opt["flow_id"] for f in hass.config_entries.options.async_progress())
    witness.mark("group_ready")
    assert entry.data=={} and entry.title==title and entry.options==expected
    assert member_identity()==original_members
    assert {e.entry_id for e in hass.config_entries.async_entries("group")}==before|{entry.entry_id}
    state=hass.states.get(row.entity_id)
    assert state is not None and list(state.attributes["entity_id"])==member_ids
    if kind=="sensor":
        observed=hass.states.get(member_ids[0]);other=hass.states.get(member_ids[1]);assert observed is not None and other is not None
        assert float(state.state)==(float(observed.state)+float(other.state))/2
    else:assert state.state=="on"
    return entry,row


def leaf(hass,registry,area,tag,kind,name,value,attrs):
    row=registry.async_get_or_create(kind,"ps_group_ui_fixture",name,suggested_object_id=name)
    registry.async_update_entity(row.entity_id,area_id=area,labels={tag})
    hass.states.async_set(row.entity_id,value,{**attrs,"friendly_name":name})
    return row


async def seed(hass):
    witness.mark("fixture_labels","none")
    labels=lr.async_get(hass);areas=ar.async_get(hass);registry=er.async_get(hass)
    marker=labels.async_create("Habitus Zone").label_id
    lux_tag=labels.async_create("PilotSuite Außenhelligkeit").label_id
    assert marker=="habitus_zone" and lux_tag=="pilotsuite_aussenhelligkeit"
    rooms=[]
    for suffix in ("one","two"):
        witness.mark("fixture_labels","none")
        zone=labels.async_create("PS synthetic "+suffix).label_id
        area=areas.async_create("PS synthetic "+suffix,labels={zone})
        def make(kind,name,state,attrs):
            return leaf(hass,registry,area.id,zone,kind,"ps_lab_"+suffix+"_"+name,state,attrs)
        witness.mark("fixture_sources","presence")
        a,b,c=[make("binary_sensor",name,state,MOTION) for name,state in
               (("presence_a","on"),("presence_b","off"),("presence_candidate","off"))]
        pe,p=await native_group(hass,registry,"binary_sensor","PS Lab Presence "+suffix,[a,b],role="presence",all=False)
        witness.mark("zone_reference","presence")
        registry.async_update_entity(p.entity_id,area_id=area.id,
                                     labels={marker,zone},device_class="occupancy")
        witness.mark("fixture_sources","temperature")
        ta,tb=[make("sensor",name,state,TEMP) for name,state in (("temperature_a","18"),("temperature_b","24"))]
        witness.mark("fixture_sources","humidity")
        ha,hb=[make("sensor",name,state,RH) for name,state in (("humidity_a","40"),("humidity_b","60"))]
        te,t=await native_group(hass,registry,"sensor","PS Lab Temperature "+suffix,[ta,tb],role="temperature",type="mean",ignore_non_numeric=True)
        he,h=await native_group(hass,registry,"sensor","PS Lab Humidity "+suffix,[ha,hb],role="humidity",type="mean",ignore_non_numeric=True)
        witness.mark("zone_reference","none")
        for group in (t,h):registry.async_update_entity(group.entity_id,area_id=area.id,labels={zone})
        areas.async_update(area.id,temperature_entity_id=t.entity_id,humidity_entity_id=h.entity_id)
        rooms.append(dict(label=zone,area=area.id,display="PS Lab Presence "+suffix,
                          zone_id="ha-zone-"+p.id,presence=p.entity_id,presence_entry=pe.entry_id,
                          presence_registry=p.id,presence_leaves=[a.entity_id,b.entity_id,c.entity_id],
                          temperature=t.entity_id,humidity=h.entity_id))
    witness.mark("fixture_sources","house_lux")
    first=rooms[0]
    a=leaf(hass,registry,first["area"],first["label"],"sensor","ps_lab_lux_a","20",LUX)
    b=leaf(hass,registry,first["area"],first["label"],"sensor","ps_lab_lux_b","60",LUX)
    e,g=await native_group(hass,registry,"sensor","PS Lab Outdoor Lux",[a,b],role="house_lux",type="mean",ignore_non_numeric=True)
    # Exact existing HA zone authorization required by the actual Original route.
    witness.mark("house_reference","house_lux")
    registry.async_update_entity(g.entity_id,area_id=first["area"],labels={first["label"],lux_tag})
    await hass.async_block_till_done()
    assert float(hass.states.get(g.entity_id).state)==40
    return rooms,dict(entity=g.entity_id,entry=e.entry_id,registry=g.id,
                      a_registry=a.id,b_registry=b.id),registry


def snapshot(hass,registry):
    def group(entry):
        return dict(entry_id=entry.entry_id,options=deepcopy(dict(entry.options)),
                    state=str(entry.state),modified_at=str(entry.modified_at))
    return dict(group_entries={e.entry_id:group(e) for e in hass.config_entries.async_entries("group")},
                registry={r.id:dict(entity_id=r.entity_id,config_entry_id=r.config_entry_id,
                     unique_id=r.unique_id,area_id=r.area_id,device_id=r.device_id,
                     labels=sorted(r.labels),hidden_by=r.hidden_by,disabled_by=r.disabled_by)
                          for r in registry.entities.values()},
                reference_roles={"areas":{a.id:dict(labels=sorted(a.labels),temperature=a.temperature_entity_id,
                                            humidity=a.humidity_entity_id)
                                  for a in ar.async_get(hass).async_list_areas()},
                                 "labels":{r.label_id:r.name for r in lr.async_get(hass).async_list_labels()}},
                states={r.entity_id:dict(state=state.state,attributes=dict(state.attributes),
                                         last_updated=str(state.last_updated))
                        for r in registry.entities.values()
                        if (state:=hass.states.get(r.entity_id)) is not None},
                rules=[s.entity_id for s in hass.states.async_all("automation")],
                scenes=[s.entity_id for s in hass.states.async_all("scene")],
                scripts=[s.entity_id for s in hass.states.async_all("script")])


async def main():
    witness.mark("isolation","none");isolated()
    witness.mark("versions")
    assert __version__=="2026.12.3" and version("home-assistant-frontend")=="20261125.7"
    witness.mark("core_initialize")
    with tempfile.TemporaryDirectory(prefix="ps-native-group-ui-") as temp:
        async def no_external_adapters():return []
        network.async_load_adapters=no_external_adapters
        hass=HomeAssistant(temp);loader.async_setup(hass)
        with socket.socket() as sock:
            sock.bind(("127.0.0.1",0));port=sock.getsockname()[1]
        config={"homeassistant":{"name":"Disposable group UI","latitude":0,"longitude":0,
                    "elevation":0,"time_zone":"UTC","unit_system":"metric"},
                "http":{"server_host":"127.0.0.1","server_port":port},
                "api":{},"websocket_api":{},"config":{},"frontend":{}}
        try:
            witness.mark("core_bootstrap")
            assert await observed_bootstrap(bootstrap,core_config,requirements,config,hass,witness) is hass
            witness.mark("bootstrap_components")
            assert {"frontend","http","api","websocket_api","config"}<=hass.config.components
            assert hass.auth.get_auth_mfa_module("totp") is not None, "native default MFA must remain loaded"
            witness.mark("native_panel")
            frontend.async_register_built_in_panel(hass,"app",frontend_url_path=SLUG,
                      sidebar_title="Fixture PilotSuite App",sidebar_icon="mdi:brain",
                      require_admin=True,config={"addon":SLUG},update=True)
            witness.mark("native_owner")
            owner=await hass.auth.async_create_user("isolated-ui-owner",group_ids=[GROUP_ID_ADMIN])
            assert owner.is_owner and owner.is_admin and not owner.system_generated
            witness.mark("fixture_login")
            provider=next(p for p in hass.auth.auth_providers if p.type=="homeassistant")
            username="isolated-ui-fixture";password=token_urlsafe(24)
            await provider.async_add_auth(username,password)
            credential=await provider.async_get_or_create_credentials({"username":username})
            await hass.auth.async_link_user(owner,credential)
            if (onboarding:=hass.data.get("onboarding")) is not None:onboarding.onboarded=True
            witness.mark("service_auth")
            service=await hass.auth.async_create_system_user("isolated-ui-reader",group_ids=[GROUP_ID_ADMIN])
            token=hass.auth.async_create_access_token(await hass.auth.async_create_refresh_token(service))
            witness.mark("core_started")
            await hass.async_start();await hass.async_block_till_done()
            witness.mark("native_http")
            from homeassistant.components.http.config import async_get_and_load_store
            store=await async_get_and_load_store(hass)
            if store.pending is not None:await store.async_promote_pending()
            assert not Path(temp,"custom_components").exists()
            # Load the native group integration explicitly before constructing
            # the artificial entries. Prior native tests established its real
            # entry setup; no config group or options operation is mocked.
            witness.mark("group_component")
            assert await async_setup_component(hass,"group",{})
            await hass.async_block_till_done()
            rooms,lux,registry=await seed(hass)
            # No fixture setup Options flow may be left once read-only observation begins.
            assert not hass.config_entries.options.async_progress()
            witness.mark("snapshot","none");before=snapshot(hass,registry);events=[]
            witness.mark("event_monitor")
            @callback
            def watch(e):
                events.append({"type":e.event_type,"entity_id":e.data.get("entity_id")})
            for name in (EVENT_CALL_SERVICE,"automation_triggered","entity_registry_updated",
                         "device_registry_updated","area_registry_updated","label_registry_updated"):
                hass.bus.async_listen(name,watch)
            @callback
            def watch_state(event):
                if event.data.get("entity_id") in before["states"]:
                    watch(event)
            hass.bus.async_listen(EVENT_STATE_CHANGED,watch_state)
            @callback
            def entry_change(change,entry):
                events.append({"type":"config_entry_dispatcher","entry_id":entry.entry_id})
            async_dispatcher_connect(hass,SIGNAL_CONFIG_ENTRY_CHANGED,entry_change)
            # Diagnostic only, never supplies permission: exact pathname hash
            # membership among already installed public frontend package assets.
            # No name/content of any asset is published. Failure returns an
            # empty proof inventory and does not change the native/UI checks.
            try:assets=frontend_asset_hashes(frontend._frontend_root(None))
            except (OSError,ValueError,TypeError,AttributeError):assets=[]
            witness.mark("seed_ready")
            send(dict(port=port,slug=SLUG,owner=owner.id,token=token,browser={"username":username,"password":password},
                      rooms=rooms,lux=lux,allowed_entities=[r.entity_id for r in registry.entities.values()],frontend_asset_hashes=assets))
            while line:=await asyncio.to_thread(sys.stdin.readline):
                witness.mark("native_audit")
                assert json.loads(line)=={"operation":"audit"}
                await hass.async_block_till_done()
                after=snapshot(hass,registry)
                send(dict(before=before,after=after,events=events,
                          remaining_flows=[r["flow_id"] for r in hass.config_entries.options.async_progress()]))
        except BaseException as exc:
            # Capture the original phase/class before shutdown can mask it.
            witness.fail(exc)
            raise
        finally:await hass.async_stop()


if __name__=="__main__":
    try:asyncio.run(main())
    except BaseException as exc:
        witness.fail(exc)
        raise
