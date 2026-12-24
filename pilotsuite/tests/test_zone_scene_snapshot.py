from pathlib import Path
import runpy
import unittest

api = runpy.run_path(str(Path(__file__).resolve().parents[2] /
    "custom_components/pilotsuite_single_action/zone_scene_snapshot.py"))
capture, compare = api["capture_scene"],api["compare_scene"]


def row(entity, power, **attrs):
    return {"entity_id":entity,"state":power,"attributes":attrs}


class SceneTest(unittest.TestCase):
    def test_selected_scope_off_and_exact_temperature(self):
        states = {
            "light.off":row("light.off","off",brightness=245),
            "light.desk":row("light.desk","on",brightness=127,color_mode="color_temp",color_temp_kelvin=2700),
            "light.foreign":row("light.foreign","on",color_mode="onoff"),
        }
        allow={"light.off","light.desk"}
        targets = capture(states,allow,{"light"},selected=set(states)).entities
        self.assertEqual(targets,{"light.off":{"state":"off"},
            "light.desk":{"state":"on","color_mode":"color_temp","brightness":127,"color_temp_kelvin":2700}})
        self.assertEqual(capture(states,allow,{"switch"}).entities,{})

    def test_scope_and_explicit_safe_media_or_switch(self):
        states = {entity:row(entity,power) for entity,power in [
            ("switch.coffee","on"),("switch.ok","off"),("media_player.tv","playing"),("media_player.other","off")]}
        result=capture(states,set(states),{"switch","media_player"},
            qualified={"switch.ok","media_player.tv","media_player.other"})
        self.assertEqual(set(result.entities),{"switch.ok","media_player.other"})
        self.assertEqual(set(result.skipped),{"switch.coffee","media_player.tv"})

    def test_bad_values_and_restore_placeholders_excluded(self):
        states={
            "light.one":row("light.one","on",brightness=100,color_mode="rgb",rgb_color=[255,-1,0]),
            "light.two":row("light.two","off",restored=True),
            "light.group":row("light.group","off",entity_id=["light.one"]),
            "light.three":row("light.three","on",brightness=20,color_mode="brightness",effect="rainbow"),
        }
        result=capture(states,set(states),{"light"})
        self.assertEqual(result.entities,{})
        self.assertEqual(set(result.skipped),set(states))

    def test_compare_changed_unchanged_unknown_and_other_scope(self):
        states={
            "light.off":row("light.off","off"),
            "light.change":row("light.change","on",brightness=80,color_mode="brightness"),
            "light.unknown":row("light.unknown","unavailable"),
        }
        entries={e:{"state":"off"} for e in {*states,"light.foreign"}}
        diff=compare(entries,states,set(states))
        self.assertEqual({d.entity:d.status for d in diff},
            {"light.off":"unchanged","light.change":"changed","light.unknown":"unknown"})
        diff=compare({"light.change":{"state":"on","hs_color":[30,30]}},states,set(states))
        self.assertEqual(diff[0].status,"unknown")

    def test_native_loaded_scene_excludes_unsafe_attributes(self):
        from types import SimpleNamespace
        native=lambda entity,power,**attrs:SimpleNamespace(**row(entity,power,**attrs))
        saved={'light.one':native('light.one','off',token='not returned'),
               'light.two':native('light.two','on',color_mode='onoff'),
               'light.three':native('light.three','on',effect='unreproducible')}
        current={'light.one':native('light.one','on',color_mode='onoff',private='not returned'),
                 'light.two':native('light.two','on',color_mode='onoff')}
        compare_loaded=api['compare_loaded_light_scene']
        diff={r.entity:r for r in compare_loaded(saved,current,saved)}
        self.assertEqual(diff['light.one'].status,'changed')
        self.assertEqual(diff['light.one'].target,{'state':'off'})
        self.assertNotIn('private',diff['light.one'].current)
        self.assertEqual(diff['light.two'].status,'unchanged')
        self.assertEqual(diff['light.three'].status,'unknown')
        self.assertIsNone(compare_loaded(saved,current,{'light.one'}))


class DepartureCoverageTest(unittest.TestCase):
    def setUp(self):
        from dataclasses import replace
        self.replace = replace
        self.scope = api["DepartureScope"]("binary_sensor.office", "a" * 32, "1" * 64)
        self.identity = api["DepartureIdentity"]
        self.leaf = api["DepartureCurrentLeaf"]
        self.target = api["DepartureTarget"]
        self.project = api["project_departure_coverage"]
        make = lambda name, n: self.identity(self.scope, name, f"{n:032x}", f"{n:064x}")
        self.covered = make("light.covered", 1)
        self.active = make("switch.charger", 2)
        self.off = make("light.off_outside", 3)
        self.exempt = make("switch.always_on", 4)
        self.unknown = make("switch.unknown", 5)
        self.target_only = make("light.not_selected", 6)
        self.scene = api["DepartureStaticScene"](self.scope, "scene.leave_office", "b" * 32,
            "2" * 64, True, True, (self.target(self.covered, "off"), self.target(self.target_only, "off")))
        self.checked = (self.covered, self.active, self.off, self.unknown)
        self.exemptions = (self.exempt,)
        self.leaves = tuple(self.current(identity, power) for identity, power in (
            (self.covered, "on"), (self.active, "on"), (self.off, "off"),
            (self.exempt, "on"), (self.unknown, "unavailable"), (self.target_only, "off")))

    def current(self, identity, state):
        return self.leaf(identity, True, True, True, True, True, identity.entity, state, False, False)

    def run_projection(self, **updates):
        params = dict(scope=self.scope, selected_scene=self.scene.identity(), scene=self.scene, checked=self.checked, exempt=self.exemptions,
                      current_leaves=self.leaves)
        return self.project(**(params | updates))

    def test_exact_five_statuses_and_configuration_separate_from_power(self):
        result = self.run_projection()
        self.assertEqual(result.basis, "explicit_selected_zone_leaves_only")
        self.assertEqual(result.scene_entity, self.scene.entity)
        self.assertEqual(result.scene_revision, self.scene.revision)
        self.assertEqual({r.entity:(r.status,r.current_state,r.scene_target) for r in result.rows}, {
            self.covered.entity:("covered","on","off"), # scene covers it, currently still on
            self.active.entity:("outside-on","on",None), # exact overlooked chosen original
            self.off.entity:("outside-off","off",None),
            self.exempt.entity:("exempt","on",None), # no fault inferred
            self.unknown.entity:("unknown",None,None),
        })
        self.assertNotIn(self.target_only.entity, {row.entity for row in result.rows})
        self.assertFalse(hasattr(result, "house_total"))
        self.assertFalse(hasattr(result, "action"))

    def test_scene_already_off_and_one_exact_active_outside(self):
        leafs = (self.replace(self.leaves[0], state="off"), *self.leaves[1:])
        result = self.run_projection(current_leaves=leafs)
        self.assertEqual([r.entity for r in result.rows if r.status == "outside-on"], [self.active.entity])
        self.assertEqual(next(r.current_state for r in result.rows if r.entity == self.covered.entity), "off")
        self.assertEqual(next(r.status for r in result.rows if r.entity == self.exempt.entity), "exempt")

    def test_restored_assumed_unavailable_unknown_and_absent_state_are_not_off(self):
        for changed in (
            dict(state="off",restored=True), dict(state="on",assumed=True),
            dict(state="unavailable"), dict(state="unknown"), dict(state="idle"),
            dict(state=None,state_entity=None), dict(state="off",restored=None),
        ):
            with self.subTest(changed=changed):
                leafs = (self.leaves[0], self.replace(self.leaves[1], **changed), *self.leaves[2:])
                result = self.run_projection(current_leaves=leafs)
                outside = next(r for r in result.rows if r.entity == self.active.entity)
                self.assertEqual((outside.status,outside.current_state), ("unknown",None))
        leafs = (self.replace(self.leaves[0],state="unknown"), *self.leaves[1:])
        covered = next(r for r in self.run_projection(current_leaves=leafs).rows if r.entity==self.covered.entity)
        self.assertEqual((covered.status,covered.current_state,covered.scene_target),("covered",None,"off"))

    def test_readability_visibility_enabled_direct_single_leaf_strict(self):
        for flag in ("readable","enabled","visible","direct","single_leaf"):
            for value in (False, None, 1):
                with self.subTest(flag=flag,value=value):
                    leafs = (self.leaves[0],self.replace(self.leaves[1], **{flag:value}),*self.leaves[2:])
                    self.assertIsNone(self.run_projection(current_leaves=leafs))
        # A foreign or group scene target cannot be treated as an all-off scene.
        self.assertIsNone(self.run_projection(current_leaves=(*self.leaves[:-1],
            self.replace(self.leaves[-1],single_leaf=False))))

    def test_foreign_zone_replaced_registry_or_stale_revision(self):
        for identity in (
            self.replace(self.active,scope=self.replace(self.scope,anchor="binary_sensor.foreign")),
            self.replace(self.active,scope=self.replace(self.scope,registry_id="f"*32)),
            self.replace(self.active,scope=self.replace(self.scope,revision="f"*64)),
            self.replace(self.active,registry_id="f"*32),
            self.replace(self.active,revision="f"*64),
            self.replace(self.active,entity="switch.replacement"),
        ):
            with self.subTest(identity=identity):
                leafs=(self.leaves[0],self.current(identity,"on"),*self.leaves[2:])
                self.assertIsNone(self.run_projection(current_leaves=leafs))
        self.assertIsNone(self.run_projection(scene=self.replace(self.scene,scope=self.replace(self.scope,revision="f"*64))))
        self.assertIsNone(self.run_projection(current_leaves=(self.leaves[0],
            self.replace(self.leaves[1],state_entity="switch.foreign"),*self.leaves[2:])))

    def test_static_all_off_scene_required_and_no_script_or_dynamic(self):
        for scene in (
            self.replace(self.scene,verified_static=False),
            self.replace(self.scene,readable=False),
            self.replace(self.scene,entity="script.house_off"),
            self.replace(self.scene,targets=()),
            self.replace(self.scene,targets=(self.target(self.covered,"on"),self.target(self.target_only,"off"))),
            self.replace(self.scene,targets=(self.target(self.covered,"unknown"),self.target(self.target_only,"off"))),
            self.replace(self.scene,revision="not-a-revision"),
            self.replace(self.scene,registry_id=self.covered.registry_id),
        ):
            with self.subTest(scene=scene):
                self.assertIsNone(self.run_projection(scene=scene, selected_scene=scene.identity()))

    def test_scene_selection_revision_and_registry_must_match_current(self):
        for scene in (self.replace(self.scene,revision="f"*64),
                      self.replace(self.scene,registry_id="f"*32),
                      self.replace(self.scene,entity="scene.replacement")):
            self.assertIsNone(self.run_projection(scene=scene))
        self.assertIsNone(self.run_projection(selected_scene=None))

    def test_duplicate_entity_registry_and_conflicting_selection_exemption_denied(self):
        alias = self.replace(self.active,entity="switch.alias")
        conflict = self.replace(self.active,registry_id="f"*32)
        for selection in (
            self.checked+(self.active,),self.checked+(alias,),self.checked+(conflict,),
            self.checked+(self.exempt,),
        ):
            self.assertIsNone(self.run_projection(checked=selection))
        self.assertIsNone(self.run_projection(exempt=(self.exempt,self.covered)))
        self.assertIsNone(self.run_projection(exempt=(self.exempt,self.replace(self.covered,entity="light.alias"))))
        self.assertIsNone(self.run_projection(scene=self.replace(self.scene,targets=self.scene.targets+self.scene.targets)))
        self.assertIsNone(self.run_projection(current_leaves=(*self.leaves[:-1],self.leaves[0])))
        # Target identity changed despite an unchanged entity ID.
        self.assertIsNone(self.run_projection(scene=self.replace(self.scene,targets=(
            self.target(self.replace(self.covered,revision="f"*64),"off"),self.scene.targets[1]))))

    def test_missing_extra_or_unselected_foreign_records_never_disclose_partial_rows(self):
        foreign=self.replace(self.active,entity="switch.foreign",registry_id="f"*32)
        for leafs in (self.leaves[:-1], self.leaves+(self.current(foreign,"on"),),
                      (*self.leaves[:-1],self.current(foreign,"on"))):
            self.assertIsNone(self.run_projection(current_leaves=leafs))
        # A generic unrelated object cannot be substituted for an explicit identity.
        self.assertIsNone(self.run_projection(checked=self.checked+("switch.foreign",)))
        self.assertIsNone(self.run_projection(checked=(),exempt=()))

    def test_bounded_roster_and_identity_shape(self):
        make = lambda n: self.identity(self.scope, f"light.chosen_{n}", f"{n:032x}", f"{n:064x}")
        identities=tuple(make(n) for n in range(10,42))
        leafs=tuple(self.current(identity,"off") for identity in identities)+(self.leaves[0],self.leaves[-1])
        result=self.run_projection(checked=identities,exempt=(),current_leaves=leafs)
        self.assertEqual(len(result.rows),32)
        extra=make(42)
        self.assertIsNone(self.run_projection(checked=identities+(extra,),exempt=(),
            current_leaves=leafs+(self.current(extra,"on"),)))
        self.assertIsNone(self.run_projection(scene=self.replace(self.scene,
            targets=tuple(self.target(make(n),"off") for n in range(10,43)))))
        for identity in (self.replace(self.active,entity="media_player.tv"),
                         self.replace(self.active,registry_id="not-registry"),
                         self.replace(self.active,revision="not-revision")):
            self.assertIsNone(self.run_projection(checked=(identity,),exempt=()))
