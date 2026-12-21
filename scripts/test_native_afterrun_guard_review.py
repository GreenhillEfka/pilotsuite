"""Call the installed native WS handler with a scoped, private fixture store."""
import asyncio
from copy import deepcopy
from types import SimpleNamespace as NS
from unittest.mock import Mock, patch

from custom_components.pilotsuite_single_action import native_afterrun_guard_review as adapter
from custom_components.pilotsuite_single_action.afterrun_guard_choices import ROLES

ANCHOR="binary_sensor.demo"
RULE="automation.demo"
HELPER="input_number.demo"
PATH="action/0/choose/0/sequence/0"


async def main():
    hass=NS()
    durable={}
    stores=[]
    permitted=set()
    binding=["ab"*32]

    class Store:
        def __init__(self,_hass,_version,key,**options):
            self.key=key
            stores.append(options)

        async def async_load(self):
            return deepcopy(durable.get(self.key))

        async def async_save(self,payload):
            durable[self.key]=deepcopy(payload)

    def entity(entity,labels,area="demo"):
        return NS(entity_id=entity,id="registry-"+entity,unique_id="unique-"+entity,
                  area_id=area,labels=set(labels),domain=entity.split(".")[0],disabled=False,hidden_by=None)

    rows=[entity(ANCHOR,("habitus_zone","demo"))]
    for n,(role,label) in enumerate(ROLES.items()):
        rows.append(entity("input_boolean.g"+str(n),("demo",label)))
    rows.append(entity("input_boolean.foreign",("demo",next(iter(ROLES.values()))),"other"))
    permitted.update(row.entity_id for row in rows)
    hass.states=NS(get=lambda entity: NS(entity_id=entity,state="off",attributes={}))
    area=NS(id="demo",labels={"habitus_zone","demo"})
    known=set(ROLES.values())|{"habitus_zone","demo"}

    def connection(actor,token):
        user=NS(id=actor,is_admin=True,permissions=NS(check_entity=lambda entity,_policy:entity in permitted))
        return NS(user=user,refresh_token_id=token,send_result=Mock(),send_error=Mock())

    owner=connection("owner","session")
    wrong=connection("owner","wrong")
    foreign=connection("foreign","session-other")

    async def principal(conn):return conn.user

    def exact(_actor,anchor,rule,helper,path):
        if (anchor,rule,helper,path)!=(ANCHOR,RULE,HELPER,PATH):return None
        return {"binding":(anchor,rule,binding[0],helper,"timer.demo"),"baseline":10}

    with patch.object(adapter,"Store",Store),patch.object(adapter.ws,"async_register_command") as register, \
         patch.object(adapter.er,"async_get",return_value=NS(entities={row.entity_id:row for row in rows})), \
         patch.object(adapter.ar,"async_get",return_value=NS(async_get_area=lambda area_id:area if area_id=="demo" else None)), \
         patch.object(adapter.lr,"async_get",return_value=NS(async_get_label=lambda label:label if label in known else None)):
        adapter.register_afterrun_guard_review(hass,principal=principal,resolve_current=exact)
        assert register.call_count==1
        ws_handler=register.call_args.args[1].__wrapped__.__wrapped__

        async def call(conn,op,**extra):
            conn.send_result.reset_mock()
            conn.send_error.reset_mock()
            await ws_handler(hass,conn,{"id":1,"operation":op,"anchor":ANCHOR,"rule":RULE,"helper":HELPER,"path":PATH,**extra})
            if conn.send_error.called:return None
            return conn.send_result.call_args.args[1]

        choices=(await call(owner,"choices"))["choices"]
        assert len(choices)==3 and all(set(row)=={"role","entity"} for row in choices),choices
        selection={row["role"]:{"entity":row["entity"],"clear_when":"off"} for row in choices}
        planned=await call(owner,"preview",selection=selection)
        assert planned["active"] is False and not durable
        assert await call(wrong,"confirm",proof=planned["proof"],confirmed=True) is None
        assert not durable
        denied=choices[0]["entity"]
        permitted.remove(denied)
        assert await call(owner,"confirm",proof=planned["proof"],confirmed=True) is None
        permitted.add(denied)
        planned=await call(owner,"preview",selection=selection)
        assert await call(owner,"confirm",proof=planned["proof"],confirmed=True)=={"status":"review_only","active":False}
        assert await call(owner,"confirm",proof=planned["proof"],confirmed=True) is None
        assert (await call(foreign,"status"))["status"]=="not_reviewed"
        assert (await call(owner,"status"))["status"]=="review_only"
        table=next(iter(durable.values()))["rows"]
        record=next(iter(table.values()))
        assert record["config"]["enabled"] is False and record["status"]=="review_only"
        assert any(item.get("read_only") for item in stores) and all(item.get("private") for item in stores)
        binding[0]="ff"*32
        assert (await call(owner,"status"))=={"status":"changed","active":False}
        print("PASS native passive afterrun review: exact zone, private identities, actor/session, revoked guard, no activation")


if __name__=="__main__":
    asyncio.run(main())
