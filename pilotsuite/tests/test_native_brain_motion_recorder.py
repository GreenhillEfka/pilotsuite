"""Execute production native endpoint bodies against a stock-shaped Recorder fake."""
import ast
from datetime import datetime, timedelta, timezone
from pathlib import Path
import runpy
import sys
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]/"custom_components/pilotsuite_single_action"
engine=runpy.run_path(str(ROOT/"brain_motion_routes.py"))
A="binary_sensor.anchor_a"
B="binary_sensor.anchor_b"
X="binary_sensor.motion_a"
Y="binary_sensor.motion_b"
C="binary_sensor.motion_excluded"
D="binary_sensor.motion_denied"


def functions():
    tree=ast.parse((ROOT/"native.py").read_text())
    names={"workspace_sensors","route_assignments","brain_motion_routes"}
    nodes=[node for node in ast.walk(tree) if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef))
           and node.name in names]
    assert len(nodes)==3
    for node in nodes:node.decorator_list=[]
    return compile(ast.Module(body=nodes,type_ignores=[]),str(ROOT/"native.py"),"exec")


class NativeRecorderTests(unittest.IsolatedAsyncioTestCase):
    async def execute(self,revoke=False,accessible=True):
        readable={A,B,X,Y,C} if accessible else set()
        user=SimpleNamespace(id="fixture-user",permissions=SimpleNamespace(
            check_entity=lambda key,policy:key in readable and policy=="read"))
        rows={}
        for key,tags,dclass,area in [(A,{"habitus_zone","a"},"occupancy","a"),
                (B,{"habitus_zone","b"},"occupancy","b"),(X,{"a"},"motion","a"),
                (Y,{"b"},"motion","b"),(C,{"b"},"presence","b"),(D,{"a"},"motion","a")]:
            rows[key]=SimpleNamespace(entity_id=key,labels=tags,domain="binary_sensor",
                disabled=False,hidden_by=None,device_class=dclass,original_device_class=None,area_id=area)
        registry=SimpleNamespace(entities=rows,async_get=rows.get)

        async def principal(connection):return user
        async def rooms(*args):return [],None,[],()
        async def execute_job(function,*args):return function(*args)
        queries=[]
        def get_history(hass,start,end,ids,filters,snapshot,significant,minimal,no_attrs,compressed):
            queries.append((start,end,ids,filters,snapshot,significant,minimal,no_attrs,compressed))
            if revoke:readable.remove(X)
            def history(*values):
                return [SimpleNamespace(last_changed=start+timedelta(seconds=t),state=s,attributes={})
                        for t,s in values]
            return {X:history((0,"on"),(4,"off"),(5,"on"),(7,"off"),
                              (10,"on"),(11,"off"),(20,"on")),
                    Y:history((0,"off"),(2,"on"),(6,"unavailable"),(13,"off"),(22,"on"))}

        hass=SimpleNamespace(states={},config=SimpleNamespace(config_dir="/unused"),
                             async_add_executor_job=execute_job)
        recorder=ModuleType("homeassistant.components.recorder")
        recorder.get_instance=lambda h:SimpleNamespace(async_add_executor_job=execute_job)
        recorder.history=SimpleNamespace(get_significant_states=get_history)
        scope=dict(Place=engine["Place"],recorded_motion_routes=engine["recorded_motion_routes"],
            read_confirmed_topology=lambda *args:SimpleNamespace(links=(),status="missing",revision=None),
            hass=hass,datetime=datetime,timedelta=timedelta,timezone=timezone,POLICY_READ="read",
            source=SimpleNamespace(_principal=principal,_active=lambda:True),
            er=SimpleNamespace(async_get=lambda h:registry),
            ar=SimpleNamespace(async_get=lambda h:SimpleNamespace(async_get_area=lambda a:SimpleNamespace(labels={a}))),
            lr=SimpleNamespace(async_get=lambda h:SimpleNamespace(async_get_label=lambda tag:True)),
            workspace_listing=lambda h,r,u,a:{"zones":[{"anchor":k} for k in (A,B)
                if u.permissions.check_entity(k,"read")]},existing_subrooms=rooms)
        exec(functions(),scope)
        replies=[]
        connection=SimpleNamespace(send_result=lambda *args:replies.append(("result",*args)),
                                   send_error=lambda *args:replies.append(("error",*args)))
        with patch.dict(sys.modules,{"homeassistant.components.recorder":recorder}):
            await scope["brain_motion_routes"](hass,connection,{"id":42})
        return queries,replies

    async def test_native_permission_and_recorder_shape(self):
        queries,replies=await self.execute()
        self.assertEqual(len(queries),1)
        start,end,ids,*flags=queries[0]
        self.assertEqual(end-start,timedelta(hours=6))
        self.assertEqual(ids,sorted([X,Y,C]))
        self.assertEqual(flags,[None,True,False,False,False,False])
        status,m_id,report=replies[0]
        self.assertEqual((status,m_id),("result",42))
        self.assertEqual((report["recorded_inputs"],report["assigned_inputs"]),(2,3))
        self.assertEqual(report["sensor_sequences"],[
            {"from":X,"to":Y,"count":1},{"from":Y,"to":X,"count":1}
        ])

    async def test_does_not_read_denied_workspace(self):
        queries,replies=await self.execute(accessible=False)
        self.assertEqual(queries,[])
        self.assertEqual(replies[0][2]["assigned_inputs"],0)

    async def test_revocation_discarded_after_native_read(self):
        queries,replies=await self.execute(revoke=True)
        self.assertEqual(len(queries),1)
        self.assertEqual(replies,[("error",42,"changed","Refresh required")])
