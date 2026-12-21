import importlib
import unittest

from test_afterrun_review import package

mod=importlib.import_module(package.__name__+".afterrun_enrollment")
BINDING=("binary_sensor.demo","automation.demo","ab"*32,"input_number.demo","timer.demo")
ROLES=("manual_override","productive_hold","forgetting_safeguard")


class EnrollmentTest(unittest.TestCase):
    def setUp(self):
        anchor,rule,_,helper,timer=BINDING
        self.guards=[{"role":role,"entity":f"input_boolean.g{i}","clear_when":"on" if i==2 else "off"}
            for i,role in enumerate(ROLES)]
        self.config={"schema":mod.SCHEMA,"enabled":True,"anchor":anchor,"rule":rule,
                     "helper":helper,"timer":timer,"guards":self.guards}
        self.states={g["entity"]:{"entity_id":g["entity"],"state":g["clear_when"],"attributes":{}}
            for g in self.guards}

    def resolve(self,config=None,allow=lambda _entity,_role:True):
        return mod.resolve_enrollment(self.config if config is None else config,{"binding":BINDING},allow_entity=allow)

    def test_explicit_roles_and_polarity_are_bound(self):
        scope=self.resolve()
        self.assertIsNotNone(scope)
        self.assertTrue(mod.clear_snapshot(scope,binding=BINDING,states=self.states))
        self.assertFalse(mod.clear_snapshot(scope,binding=BINDING[:2]+("cd"*32,)+BINDING[3:],states=self.states))
        for value in ("off","unavailable","unknown"):
            self.states["input_boolean.g2"]["state"]=value
            self.assertFalse(mod.clear_snapshot(scope,binding=BINDING,states=self.states))

    def test_missing_duplicate_unreadable_or_restored_guard_fail_closed(self):
        self.assertIsNone(self.resolve(self.config|{"enabled":False}))
        self.assertIsNone(self.resolve(self.config|{"guards":self.guards[:2]}))
        self.assertIsNone(self.resolve(self.config|{"guards":[*self.guards[:2],self.guards[0]]}))
        self.assertIsNone(self.resolve(allow=lambda _entity,role:role!="productive_hold"))
        scope=self.resolve()
        self.states["input_boolean.g0"]["attributes"]={"restored":True}
        self.assertFalse(mod.clear_snapshot(scope,binding=BINDING,states=self.states))
