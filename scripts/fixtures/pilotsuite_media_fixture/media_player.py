"""Actual HA platform/entity/device lifecycle with no equipment or I/O."""
from homeassistant.components.media_player import (
    MediaPlayerEntity, MediaPlayerEntityFeature, MediaPlayerState,
)
from homeassistant.helpers.device_registry import DeviceInfo
from . import DOMAIN

class FixtureMedia(MediaPlayerEntity):
    _attr_should_poll = False
    _attr_has_entity_name = False
    _attr_name = 'Fixture Same Media Name'
    def __init__(self, unique, device, state, features, title=None, volume=None):
        self._attr_unique_id = unique
        self._attr_device_info = DeviceInfo(
            # Same actual device display name, different registry identifiers.
            identifiers={(DOMAIN, device)}, name='Fixture physical device',
            manufacturer='Disposable local fixture', model='Inert')
        self._attr_state = state
        self._attr_supported_features = features
        self._attr_media_title = title
        self._attr_volume_level = volume

    async def async_media_play(self):
        self.hass.data[DOMAIN]['calls'].append((self.entity_id,'play'))

    async def async_media_pause(self):
        self.hass.data[DOMAIN]['calls'].append((self.entity_id,'pause'))

    async def async_set_volume_level(self, volume):
        self.hass.data[DOMAIN]['calls'].append((self.entity_id,'volume',volume))

async def async_setup_entry(hass, entry, async_add_entities):
    play=MediaPlayerEntityFeature.PLAY|MediaPlayerEntityFeature.PAUSE
    items=[
        FixtureMedia('first','shared',MediaPlayerState.PLAYING,play,'Fixture playback title'),
        FixtureMedia('second','shared',MediaPlayerState.IDLE,MediaPlayerEntityFeature.VOLUME_SET,volume=.25),
        FixtureMedia('other','other',MediaPlayerState.PLAYING,MediaPlayerEntityFeature.PAUSE,'Fixture other device title'),
        FixtureMedia('foreign','foreign',MediaPlayerState.PLAYING,MediaPlayerEntityFeature.PAUSE,'Fixture foreign zone title'),
    ]
    hass.data[DOMAIN]['entities']={item.unique_id:item for item in items}
    async_add_entities(items)
