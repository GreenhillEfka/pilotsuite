"""Pure guard regression; pinned genuine WS routing fixture is separate."""
import importlib
from pathlib import Path
import sys
from types import ModuleType, SimpleNamespace as N
from unittest import TestCase
from unittest.mock import patch

package=ModuleType('scene_leaf_identity_fixture');package.__path__=[str(Path(__file__).resolve().parents[2]/'custom_components/pilotsuite_single_action')];sys.modules[package.__name__]=package
identity=importlib.import_module(package.__name__+'.scene_leaf_identity')

class SceneLeafIdentityTests(TestCase):
    def test_group_markers_even_ordinary_platform(self):
        entry=N(platform='known',entity_id='light.fixture')
        self.assertTrue(identity.single_leaf(None,entry,N(attributes={})))
        for attrs in ({'entity_id':[]},{'group':False},{'is_hue_group':True},{'hue_type':'room'},{'hue_type':'zone'}):
            self.assertFalse(identity.single_leaf(None,entry,N(attributes=attrs)),attrs)

    def test_only_exact_loaded_hue_leaf_shape(self):
        entry=N(platform='hue',entity_id='light.fixture')
        state=N(attributes={})
        def hue(kind,module,**attrs):
            klass=type(kind,(),{'__module__':module})
            owner=klass();owner.entity_id=entry.entity_id
            for name,value in attrs.items():setattr(owner,name,value)
            return owner
        v1='homeassistant.components.hue.v1.light';v2='homeassistant.components.hue.v2.light'
        loaded=None
        helpers=ModuleType(package.__name__+'.parameters');helpers.native_component=lambda *_:N(get_entity=lambda _:loaded)
        with patch.dict(sys.modules,{helpers.__name__:helpers}):
            self.assertFalse(identity.single_leaf(None,entry,state))
            for loaded in (hue('HueLight',v1,is_group=False),hue('HueLight',v2)):
                self.assertTrue(identity.single_leaf(None,entry,state))
            for loaded in (hue('HueLight',v1,is_group=True),hue('HueLight',v1),hue('HueLight',v2,group=object()),hue('HueLight',v2,hue_group=object()),hue('GroupedHueLight','homeassistant.components.hue.v2.group'),hue('HueGradientSegmentLight',v2),hue('HueLight','other')):
                self.assertFalse(identity.single_leaf(None,entry,state),type(loaded))
