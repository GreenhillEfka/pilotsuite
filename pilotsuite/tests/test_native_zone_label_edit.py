"""Execute the production endpoint with native registry and admin test doubles."""
import ast
from pathlib import Path
import runpy
from types import SimpleNamespace
import unittest

ROOT=Path(__file__).resolve().parents[2]/"custom_components/pilotsuite_single_action"
helpers=runpy.run_path(str(ROOT/"native_zone_label_edit.py"))
project=runpy.run_path(str(ROOT/"zone_label_membership.py"))["project_zone_label_membership"]
A="binary_sensor.anchor"
E="light.desk"


class NativeZoneLabelEditTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        tree=ast.parse((ROOT/"native.py").read_text())
        node=next(n for n in ast.walk(tree) if isinstance(n,ast.AsyncFunctionDef) and n.name=="zone_label_membership")
        node.decorator_list=[]
        self.entries={}
        self.devices={}
        def entry(e,labels,area):
            self.entries[e]=SimpleNamespace(id=e,entity_id=e,domain=e.split(".")[0],labels=set(labels),
                area_id=area,device_id=None,disabled=False,hidden_by=None)
        entry(A,["habitus_zone","work"],"work")
        entry(E,["kitchen","user_mark"],"kitchen")
        self.add=entry
        self.writes=[]
        def update(entity_id,*,labels):
            self.writes.append((entity_id,set(labels)))
            self.entries[entity_id].labels=set(labels)
        registry=SimpleNamespace(async_get=self.entries.get,entities=self.entries,async_update_entity=update)
        self.admin=True
        self.readable={A,E}
        self.hass=object()
        places=lambda a:SimpleNamespace(labels={a})
        adapt=lambda api:SimpleNamespace(async_get=lambda h:api)
        async def admin(conn):
            return SimpleNamespace(id="admin",permissions=SimpleNamespace(
                check_entity=lambda e,p:p=="read" and e in self.readable)) if self.admin else None
        namespace=dict(helpers, self_admin=admin, er=adapt(registry),
            ar=adapt(SimpleNamespace(async_get_area=places)),
            dr=adapt(SimpleNamespace(async_get=self.devices.get)),
            lr=adapt(SimpleNamespace(async_get_label=lambda key:key in {"habitus_zone","work","kitchen"})),
            workspace_listing=lambda h,r,u,a:{"zones":[{"anchor":A}]} if A in self.readable else None,
            hass=self.hass,POLICY_READ="read",label_previews=helpers["LabelPreviews"]())
        exec(compile(ast.Module(body=[node],type_ignores=[]),str(ROOT/"native.py"),"exec"),namespace)
        self.handler=namespace["zone_label_membership"]
        self.replies=[]
        self.conn=SimpleNamespace(refresh_token_id="session",send_error=lambda *args:self.replies.append(("error",*args)),
                                  send_result=lambda *args:self.replies.append(("ok",*args)))

    async def request(self,action,**kw):
        await self.handler(self.hass,self.conn,{"id":7,"anchor":A,"entity":E,"action":action,**kw})
        return self.replies[-1]

    async def preview(self,desired=True):
        inspected=(await self.request("inspect"))[2]
        return (await self.request("preview",revision=inspected["revision"],present=desired))[2]

    def test_shared_service_is_exact_id_in_each_readable_zone_only(self):
        other="binary_sensor.other"
        self.add(other,["habitus_zone","other"],"other")
        shared="media_player.shared"; vacuum="vacuum.shared"; twin="media_player.twin"; hidden="media_player.hidden"
        self.add(shared,["work","other"],"work")
        self.add(vacuum,["work","other"],"work")
        self.add(twin,["other"],"other")
        self.add(hidden,["work","other"],"work")
        self.entries[hidden].hidden_by="user"
        self.readable.update((other,shared,vacuum,twin,hidden))
        owners={"work":{A},"other":{other}}
        def projected(anchor,anchors={A,other}):
            return project(self.entries.values(),anchor=anchor,tag_owners=owners,
                readable_anchors=anchors,can_read=lambda entity:entity in self.readable)
        for anchor,tag in ((A,"work"),(other,"other")):
            rows=projected(anchor)["items"]
            self.assertEqual({row["entity"] for row in rows if row["relation"]=="shared_service"},{shared,vacuum})
            self.assertTrue(all(row["label_ids"]==[tag] for row in rows if row["relation"]=="shared_service"))
            self.assertNotIn(hidden,{row["entity"] for row in rows})
        self.readable.remove(shared)
        self.assertNotIn(shared,{row["entity"] for row in projected(A)["items"]})
        self.assertFalse(any(row["relation"]=="shared_service" for row in projected(A,{A})["items"]))
        self.assertEqual(projected(other,{A})["items"],[])
        self.assertEqual(self.entries[vacuum].area_id,"work")
        self.assertEqual(self.writes,[])

    async def test_native_add_remove_preserves_other_and_multi_zone_labels(self):
        preview=await self.preview()
        args=dict(revision=preview["revision"],present=True,preview=preview["preview"])
        self.assertEqual(self.writes,[])
        result=await self.request("save",**args)
        self.assertTrue(result[2]["present"])
        self.assertEqual(self.writes,[(E,{"kitchen","user_mark","work"})])
        self.assertEqual((await self.request("save",**args))[0],"error")
        preview=await self.preview(False)
        result=await self.request("save",revision=preview["revision"],present=False,preview=preview["preview"])
        self.assertFalse(result[2]["present"])
        self.assertEqual(self.writes[-1],(E,{"kitchen","user_mark"}))

    async def test_direct_tag_round_trip_preserves_device_tag_and_location(self):
        entity=self.entries[E]
        entity.device_id='shared_device'
        self.devices[entity.device_id]=SimpleNamespace(labels={'work','device_tag'},area_id='work')
        original_entity_labels=entity.labels.copy()
        original_identity=entity.id
        original_area=entity.area_id
        device=self.devices[entity.device_id]

        def direct_rows():
            return project(self.entries.values(),anchor=A,tag_owners={'work':{A}},
                readable_anchors={A},can_read=lambda entity:entity in self.readable)['items']

        self.assertEqual(direct_rows(),[])
        for desired in (True,False):
            preview=await self.preview(desired)
            self.assertEqual(preview['present'],not desired)
            reply=await self.request('save',revision=preview['revision'],present=desired,preview=preview['preview'])
            self.assertEqual(reply[0],'ok')
            self.assertEqual(reply[2]['present'],desired)
            self.assertEqual([row['entity'] for row in direct_rows()],[E] if desired else [])
            self.assertEqual(device.labels,{'work','device_tag'})
            self.assertEqual(device.area_id,'work')
            self.assertEqual(entity.area_id,original_area)
            self.assertEqual(entity.id,original_identity)
            self.assertEqual(entity.labels,original_entity_labels|({'work'} if desired else set()))
        self.assertEqual(len(self.entries),2)
        self.assertEqual(len(self.writes),2)

    async def test_stale_external_change_and_wrong_session_never_write(self):
        preview=await self.preview()
        args=dict(revision=preview["revision"],present=True,preview=preview["preview"])
        self.entries[E].labels.add("added_externally")
        self.assertEqual((await self.request("save",**args))[0],"error")
        preview=await self.preview()
        args.update(revision=preview["revision"],preview=preview["preview"])
        self.conn.refresh_token_id="new-session"
        self.assertEqual((await self.request("save",**args))[0],"error")
        self.assertEqual(self.writes,[])

    async def test_denial_and_ambiguous_label_ownership_fail_closed(self):
        self.admin=False
        self.assertEqual((await self.request("inspect"))[0],"error")
        self.admin=True
        self.readable.remove(E)
        self.assertEqual((await self.request("inspect"))[0],"error")
        self.readable.add(E)
        self.add("binary_sensor.hidden_owner",["habitus_zone","work"],"work")
        self.assertEqual((await self.request("inspect"))[0],"error")
        self.assertEqual(self.writes,[])
