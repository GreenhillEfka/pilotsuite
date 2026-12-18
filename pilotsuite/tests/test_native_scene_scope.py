from pathlib import Path
import runpy
import unittest

scope=runpy.run_path(str(Path(__file__).resolve().parents[2] /
                        'custom_components/pilotsuite_single_action/scene_scope.py'))
targets=scope['scene_targets']


class SceneScope(unittest.TestCase):
    def test_exact_native_scope_across_thirteen_zones(self):
        for i in range(13):
            with self.subTest(zone=i):
                owned=f'light.zone{i}'
                def leaf(entity):
                    return ('registry:'+entity,'revision:'+entity) if entity==owned else None
                self.assertEqual(targets([owned],[owned],leaf),((owned,'registry:'+owned,'revision:'+owned),))
                self.assertIsNone(targets([owned,'light.other'],[owned,'light.other'],leaf))
                self.assertIsNone(targets([owned],[owned],lambda _:None))

    def test_missing_opaque_mismatch_duplicate_and_nonlight_are_denied(self):
        for config,reported in ((None,None),([],[]),(['light.a'],['light.b']),
                                (['light.a','light.a'],['light.a','light.a']),
                                (['switch.a'],['switch.a']),(['light.a'],['light.a','light.a'])):
            self.assertIsNone(targets(config,reported,lambda _:('registry','revision')))

    def test_distinct_registry_identity_required(self):
        self.assertIsNone(targets(['light.a','light.b'],['light.a','light.b'],
                                  lambda _:('same-registry','revision')))

    def test_native_scope_is_bounded_and_order_independent(self):
        members=[f'light.l{i}' for i in range(33)]
        resolve=lambda e:(e,e)
        self.assertIsNone(targets(members,members,resolve))
        self.assertEqual(targets(members[:32],members[31::-1],resolve),
                         targets(members[:32],members[:32],resolve))


class NativeAdapter(unittest.TestCase):
    def test_exact_native_binding_and_denial(self):
        import importlib.util
        import sys
        from types import SimpleNamespace as N
        from unittest.mock import patch

        anchor,scene,light='binary_sensor.anchor','scene.calm','light.lamp'
        def row(entity,platform,labels):
            return N(entity_id=entity,id='id:'+entity,domain=entity.partition('.')[0],platform=platform,
                     labels=set(labels),disabled=False,hidden_by=None,unique_id='unique:'+entity,
                     entity_category=None,device_id=None,area_id='zone')
        rows={anchor:row(anchor,'registrar',['zone','habitus_zone']),
              scene:row(scene,'homeassistant',['zone','pilotsuite_zone_scene','pilotsuite_control']),
              light:row(light,'hue',['zone'])}
        policy=N(POLICY_CONTROL='control',POLICY_READ='read')
        permitted=N(permissions=N(check_entity=lambda *_:True))
        hass=N(states={anchor:N(state='off',attributes={'device_class':'presence'}),
                       scene:N(state='unknown',attributes={'entity_id':[light]})},
               services=N(has_service=lambda d,s:(d,s)==('scene','turn_on')))
        helper=N(area_registry=N(async_get=lambda _:N(async_get_area=lambda _:N(id='zone',labels={'zone'}))),
                 device_registry=N(async_get=lambda _:None),
                 entity_registry=N(async_get=lambda _:N(async_get=rows.get,entities=rows)),
                 label_registry=N(async_get=lambda _:N(async_get_label=lambda _:True)))
        pkg='test_scene_companion'
        path=Path(__file__).resolve().parents[2] / 'custom_components/pilotsuite_single_action/scene_scope.py'
        spec=importlib.util.spec_from_file_location(pkg+'.scene_scope',path)
        native=importlib.util.module_from_spec(spec)
        stubs={'homeassistant.auth.permissions.const':policy,'homeassistant.helpers':helper,
               'homeassistant.components.homeassistant.scene':N(entities_in_scene=lambda _h,e:[light] if e==scene else []),
               pkg:N(Binding=lambda *args:args),
               pkg+'.native':N(CONTROL_LABEL='pilotsuite_control',
                               current=lambda _h,a,e:(N(registry_id='id:'+e,revision='r'),None))}
        with patch.dict(sys.modules,stubs):
            spec.loader.exec_module(native)
            out=native.native_scene(hass,anchor,scene,permitted)
            self.assertEqual(out[0][:2],(anchor,'id:'+scene))
            self.assertEqual(out[2],(light,))
            denied=N(permissions=N(check_entity=lambda e,p:not (e==light and p=='control')))
            self.assertIsNone(native.native_scene(hass,anchor,scene,denied))
            rows[scene].platform='hue'
            self.assertIsNone(native.native_scene(hass,anchor,scene,permitted))
            rows[scene].platform='homeassistant'
            rows[scene].labels.remove('pilotsuite_zone_scene')
            self.assertIsNone(native.native_scene(hass,anchor,scene,permitted))


if __name__=='__main__':
    unittest.main()
