"""Synthetic kitchen frames reused verbatim; bind them to the saved fixture roles."""
from copy import deepcopy
from dataclasses import replace
from unittest.mock import AsyncMock

from pilotsuite.core.bound_run import Binding, Identity
from pilotsuite.core.organization import fingerprint
from scoped_kitchen_fixture import KitchenSource, RULE

SIGNAL = 'binary_sensor.lab_vacancy'
AUTOMATION = 'automation.lab_vacancy_light'


class BoundKitchenSource(KitchenSource):
    async def seed(self, service):
        common = dict(area_id='kueche', disabled_by=None)
        entities = [dict(common, entity_id=SIGNAL, name='Synthetisches Zonensignal', platform='fixture',
                         unique_id='vacancy-signal'),
                    dict(common, entity_id=AUTOMATION, name='Synthetische Lichtregel', platform='automation',
                         unique_id=RULE)]
        self.registry_data = dict(ha_instance='fixture-ha', revision='registry-1', complete=True, entities=entities)
        await service.world.replace(dict(areas=[dict(area_id='kueche', name='Küche'), dict(area_id='bad', name='Bad')],
                                         entities=deepcopy(entities), states=[], devices=[]))
        service.client.organization_registry = AsyncMock(side_effect=lambda eid: deepcopy(next(
            item for item in entities if item['entity_id'] == eid)))
        service.client.automation_config = AsyncMock(side_effect=AssertionError('No live rule lookup'))
        service.client.call_bounded_service = AsyncMock(side_effect=AssertionError('No actuator calls'))
        await service._derive()
        async def zone(name, area):
            return await service.zones.save(dict(name=name, area_ids=[area], profile='observe', enabled=True,
                                                 extra_entity_ids=[]))
        kitchen = await zone('Küche', 'kueche')
        bath = await zone('Bad / Toilette', 'bad')
        self.zone = kitchen['zone_id']
        await service.organization_save(self.zone, dict(revision=kitchen['revision'], timing='observe', confirm=True,
            assignments=dict(presence_sources=[SIGNAL], presence_automations=[AUTOMATION])))
        kitchen, = [row for row in await service.zones.list() if row['zone_id'] == self.zone]
        profile = (await service.context.get(self.zone))['organization']
        self.bind(kitchen, bath)
        scope = replace(self.views[0].scope, room_revision=kitchen['revision'])
        binding = Binding('fixture-ha', 'registry-1', fingerprint(profile), Identity(SIGNAL, 'fixture', 'vacancy-signal'),
                          Identity(AUTOMATION, 'automation', RULE))
        self.rows = tuple(replace(row, scope=scope) if row.scope.zone_id == self.zone else row for row in self.rows)
        self.views = tuple(replace(view, scope=scope, binding=binding) for view in self.views)
        why, history = self.views
        # Two plausible runs at 10:02. The picker must not guess from time alone.
        competitor = replace(why.candidates[0], event_ref='kit-ambiguous-event', run_id='lab-run-ambiguous')
        self.views = (replace(why, candidates=(*why.candidates, competitor)), history)

    def registry(self):
        return deepcopy(self.registry_data)
