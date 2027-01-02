import unittest
from unittest.mock import patch, call
from types import SimpleNamespace
import member_view
import ha_gateway

def fixture():
    keys=lambda s,n: dict(entity_id="sensor."+s,member_id="registry:"+n*32,revision=n*64)
    group=dict(keys("combined","a"),kind="aggregate",source_ids=["sensor.b","sensor.c"],sources_complete=True,name="Aggregate")
    leaves=[dict(keys(s,n),kind="sensor",source_ids=[],sources_complete=False,name="Source "+s) for s,n in [("b","b"),("c","c")]]
    request={k:group[k] for k in ("entity_id","member_id","revision")}
    return dict(schema=1,lux_candidates=[group,*leaves]),request

class Comparison(unittest.TestCase):
    def setUp(self):
        self.context,self.request=fixture()
        self.window=dict(start_us=0,end_us=7200000000)
        self.binding=member_view.comparison_binding(self.context,self.request)
        self.raw={"sensor.b":[{"lu":10,"s":"0","a":{"unit_of_measurement":"lx"}},
                              {"lu":20,"s":"unknown","a":{}}],
                  "sensor.c":[{"lu":10,"s":"20","a":{"unit_of_measurement":"lx"}},
                              {"lu":20,"s":"-2","a":{"unit_of_measurement":"lx"}}],
                  "sensor.combined":[{"lu":12,"s":"8","a":{"unit_of_measurement":"lx"}}]}

    def test_exact_selection_and_preserved_native(self):
        self.assertIsNotNone(self.binding)
        result=member_view.comparison_series(self.raw,self.binding,self.window,self.context)
        self.assertEqual(result["basis"],"today_sources")
        self.assertEqual(result["native"]["samples"][0]["value"],8)
        self.assertEqual(result["sources"][0]["samples"][0]["value"],0)
        self.assertIsNone(result["sources"][1]["samples"][1]["value"])
        self.assertEqual(result["sources"][1]["samples"][1]["status"],"missing")
        self.assertEqual(result["sources"][0]["samples"][1]["status"],"unknown")

    def test_ambiguous_and_submitted_sources_rejected(self):
        for req in [dict(self.request,sources=["sensor.b"]),dict(self.request,revision="d"*64),dict(self.request,entity_id="sensor.b")]:
            self.assertIsNone(member_view.comparison_binding(self.context,req))
        self.context["lux_candidates"][0]["source_ids"].append("sensor.b")
        self.assertIsNone(member_view.comparison_binding(self.context,self.request))

    def test_unrelated_recorder_rows_rejected(self):
        with self.assertRaises(ValueError):
            member_view.comparison_series(dict(self.raw,**{"sensor.foreign":[]}),self.binding,self.window,self.context)

    def test_group_scope_and_owner_rechecked_after_common_read(self):
        layout=SimpleNamespace(house_history_context=self.context)
        request=dict(ref="active",comparison=self.request)
        class Link:
            def __init__(self):self.calls=[];self.allowed=True
            def human(self,user,*,owner=False):
                self.calls.append(("human",user,owner))
                if not self.allowed: raise ha_gateway.Problem("approval_required")
            def ask(self,command,**kw):
                self.calls.append((command,kw));return self.records
            def __enter__(self):return self
            def __exit__(self,*args):return False
        link=Link();link.records=self.raw
        app=SimpleNamespace(key="test",marker="test",_reader=lambda *_:layout)
        def run():
            return ha_gateway.InstalledApp._comparison_history(app,"actor","scope",request,layout)
        opts=dict(entity_ids=[])
        with patch.object(ha_gateway,"channel",return_value=link),patch.object(ha_gateway.ha,"read_view",return_value={}),patch.object(ha_gateway.ha,"narrow"),patch.object(ha_gateway.ha,"house_context",return_value=self.context),patch.object(member_view,"period",return_value=(self.window,opts)):
            result=run()
            self.assertEqual(result["status"],"history_comparison")
            self.assertEqual(link.calls[0],("human","actor",True))
            self.assertEqual(link.calls[1][1]["entity_ids"],["sensor.combined","sensor.b","sensor.c"])
            self.assertEqual(link.calls[2],("human","actor",True))
        link.calls.clear()
        changed,req=fixture(); changed["lux_candidates"][1]["revision"]="f"*64
        with patch.object(ha_gateway,"channel",return_value=link),patch.object(ha_gateway.ha,"read_view",return_value={}),patch.object(ha_gateway.ha,"narrow"),patch.object(ha_gateway.ha,"house_context",side_effect=[self.context,changed]),patch.object(member_view,"period",return_value=(self.window,opts)),self.assertRaises(ha_gateway.Problem):
            run()
        self.assertEqual(len([c for c in link.calls if c[0]=="history/history_during_period"]),1)
        link.calls.clear();link.allowed=False
        with patch.object(ha_gateway,"channel",return_value=link),self.assertRaises(ha_gateway.Problem):
            run()
        self.assertEqual(link.calls,[("human","actor",True)])

if __name__=="__main__":unittest.main()
