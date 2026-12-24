"""Real stock State/MediaPlayerEntityFeature, no Core startup or service."""
from enum import IntFlag, IntEnum
from pathlib import Path
import runpy
from homeassistant.const import __version__
from homeassistant.core import State
from homeassistant.components.media_player import MediaPlayerEntityFeature as F

m=runpy.run_path(str(Path(__file__).resolve().parents[1]/'custom_components/pilotsuite_single_action/media_command.py'))
features={'play': F.PLAY, 'pause': F.PAUSE, 'volume': F.VOLUME_SET}
trusted={'trusted_feature_type': F}

class ForeignFlag(IntFlag):
    PAUSE=1

class ForeignEnum(IntEnum):
    PAUSE=1

class DerivedInt(int):
    pass

def sample(mask, **attrs):
    return State('media_player.fixture','playing',{'supported_features':mask,**attrs})

for mask,allowed in ((F.PLAY|F.PAUSE,{'play','pause'}),(int(F.PLAY|F.PAUSE),{'play','pause'}),
                     (F.VOLUME_SET,{'volume'}),(int(F.VOLUME_SET),{'volume'}),
                     (ForeignFlag.PAUSE,set()),(ForeignEnum.PAUSE,set()),(DerivedInt(1),set()),
                     (True,set()),('1',set()),(1.0,set()),(-1,set()),(None,set())):
    row=sample(mask)
    assert type(row.attributes['supported_features']) is type(mask)
    for kind in features:
        assert m['allowed_media'](row.attributes,kind,features,**trusted)==(kind in allowed),(mask,kind)
        plan=m['media_command'](kind,.25 if kind=='volume' else None,row,row.last_updated.isoformat(),features,**trusted)
        assert bool(plan)==(kind in allowed),(mask,kind,plan)
        assert m['media_command'](kind,None,row,'2000-01-01T00:00:00+00:00',features,**trusted) is None
    if type(mask) is F:
        assert not m['allowed_media'](row.attributes,'pause',features), 'pure default must not trust enum'
for attrs in ({'restored':True},{'assumed_state':True}):
    assert not m['allowed_media'](sample(F.PAUSE,**attrs).attributes,'pause',features,**trusted)
print(__version__,'stock State retains HA MediaPlayerEntityFeature, capability and command plan pass only exact trusted class/plain int; unrelated flag/enum/int subclass/bool/invalid/stale/restored/assumed denied; no Core/services')
