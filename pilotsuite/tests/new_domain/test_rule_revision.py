"""One private in-memory automation storage double, no HA process or hardware."""
from unittest import TestCase
from unittest.mock import patch
if __package__:
    from . import test_app_access as stock
else:
    import test_app_access as stock

class Edit(TestCase):
    def setUp(self):
        sim=stock.RuleTests()
        sim.setUp()
        self.addCleanup(sim.doCleanups)
        self.call=sim.call
        self.client=sim.client
        self.sim=sim
        self.uid=sim.review()["rule_id"]
        # The first draft must be confirmed separately, like the real UI.
        self.assertEqual(self.call("/rule-create",dict(ticket=sim.access.app.rules.pending[stock.USER][0]))["status"],"rule_created")
        self.client.home["entities"][-1]["unique_id"]=self.uid
        snap=self.call("/snapshot")
        self.rule="automation.fresh"
        self.data=dict(sim.spec,ref=snap["layout_ref"],minutes=7,
                       edit={"entity_id":self.rule,"revision":snap["rows"]["programs"][self.rule]["revision"]})
        self.edits=[]
        def http(key,uid,config=None):
            self.assertEqual(uid,self.uid)
            if config is not None:
                self.edits.append(uid)
                sim.db[uid]=dict(config,id=uid)
                self.client.rules[self.rule]=sim.db[uid]
            return sim.db[uid]
        handler=patch("ha_rules.config_request",side_effect=http)
        handler.start()
        self.addCleanup(handler.stop)

    def plan(self):
        reply=self.call("/rule-preview",self.data)
        self.assertEqual(self.edits,[])
        self.assertEqual(reply["status"],"rule_preview")
        self.assertEqual(reply["editing"],self.rule)
        return {"ticket":reply["ticket"],"edit":True}

    def test_change_only_matching_owned_rule_then_reopen(self):
        old=self.client.rules["automation.evening"].copy()
        req=self.plan()
        self.assertEqual(self.call("/rule-create",req)["status"],"rule_updated")
        self.assertEqual(self.call("/rule-create",req)["status"],"expired")
        self.assertEqual(self.edits,[self.uid])
        self.assertEqual(self.sim.labels,[(self.rule,["z00"])])
        self.assertEqual(old,self.client.rules["automation.evening"])
        fresh=self.call("/snapshot")["rows"]["programs"][self.rule]
        self.assertTrue(fresh["managed"])
        self.assertEqual(fresh["steps"][0]["minutes"],7)
        self.assertNotEqual(fresh["revision"],self.data["edit"]["revision"])
        self.assertFalse(self.client.writes)

    def test_edit_requires_own_confirmation(self):
        req=self.plan()
        self.assertEqual(self.call("/rule-create",{"ticket":req["ticket"]})["status"],"expired")
        self.assertEqual(self.edits,[])

    def test_unrelated_or_stale_revision_never_updated(self):
        for other in ({"minutes":0},{"when":"left"},{"edit":None},
                      {"edit":dict(self.data["edit"],entity_id="automation.evening")},
                      {"edit":dict(self.data["edit"],revision="a"*64)}):
            with self.subTest(other=other):
                self.assertNotEqual(self.call("/rule-preview",dict(self.data,**other))["status"],"rule_preview")
        req=self.plan()
        self.client.rules[self.rule]["alias"]="Extern angepasst"
        self.assertNotEqual(self.call("/rule-create",req)["status"],"rule_updated")
        self.assertEqual(self.edits,[])

    def test_replaced_or_relabelled_rule_cannot_reuse_confirmation(self):
        for field,value in (("id","a"*32),("labels",["z00","extra"])):
            req=self.plan()
            entry=self.client.home["entities"][-1]
            original=entry[field]
            entry[field]=value
            self.assertNotEqual(self.call("/rule-create",req)["status"],"rule_updated")
            entry[field]=original
        self.assertEqual(self.edits,[])

    def test_write_lost_reply_is_uncertain_and_never_automatically_repeated(self):
        req=self.plan()
        from ha_rules import config_request
        def drop(key,uid,config=None):
            value=config_request(key,uid,config)
            if config is not None:
                raise TimeoutError
            return value
        with patch("ha_rules.config_request",side_effect=drop):
            self.assertEqual(self.call("/rule-create",req)["status"],"rule_uncertain")
            self.assertEqual(self.call("/rule-create",req)["status"],"expired")
        self.assertEqual(self.edits,[self.uid])

    def test_missing_registry_binding_does_not_authorize_an_edit(self):
        req=self.plan()
        self.client.home["entities"][-1].pop("unique_id")
        self.assertNotEqual(self.call("/rule-create",req)["status"],"rule_updated")
        self.assertEqual(self.edits,[])

    def test_replacement_during_reload_is_not_reported_confirmed(self):
        req=self.plan()
        from ha_rules import config_request
        def replace(key,uid,config=None):
            value=config_request(key,uid,config)
            if config is not None:
                self.client.home["entities"][-1]["id"]="a"*32
            return value
        with patch("ha_rules.config_request",side_effect=replace):
            self.assertEqual(self.call("/rule-create",req)["status"],"rule_uncertain")
        self.assertEqual(self.edits,[self.uid])

    def test_loaded_definition_can_lag_storage_without_resending_change(self):
        req=self.plan()
        from ha_gateway import Link
        before=self.client.rules[self.rule]
        send=Link.ask
        seen=[]
        def delayed(link,kind,**args):
            if self.edits and kind=="automation/config":
                seen.append(True)
                if len(seen)==1:
                    return {"config":before}
            return send(link,kind,**args)
        with patch.object(Link,'ask',delayed),patch('ha_rules.sleep'):
            self.assertEqual(self.call("/rule-create",req)["status"],"rule_updated")
        self.assertGreaterEqual(len(seen),2)
        self.assertEqual(self.edits,[self.uid])
