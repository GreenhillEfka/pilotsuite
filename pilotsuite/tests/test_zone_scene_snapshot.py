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
