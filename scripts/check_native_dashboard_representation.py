"""Regression: Lovelace async_json wire fragment vs async_load parsed config."""
import asyncio
import importlib.util
from pathlib import Path
from types import SimpleNamespace

module_path = Path(__file__).resolve().parents[1] / 'custom_components/pilotsuite_single_action/habitus_views.py'
spec = importlib.util.spec_from_file_location('habitus_views', module_path)
views = importlib.util.module_from_spec(spec)
spec.loader.exec_module(views)


class Dashboard:
    config = {'require_admin': False}

    async def async_json(self, force):
        raise AssertionError('The wire representation is not the internal config API')

    async def async_load(self, force):
        assert force is False
        return {'views': [
            {'path': 'zone', 'sections': [
                {'cards': [{'type': 'custom:summary', 'metrics': [
                    {'entity': 'sensor.zone_temperatur'},
                    {'entity': 'sensor.zone_luftfeuchtigkeit'},
                    {'entity': 'sensor.zone_beleuchtungsstarke'},
                ]}]},
                {'cards': [{'tap_action': {'action': 'navigate', 'navigation_path': '/habitus-zonen/zone-a'}},
                           {'tap_action': {'action': 'navigate', 'navigation_path': '/habitus-zonen/zone-b'}}]},
            ]},
            {'path': 'zone-a', 'subview': True, 'back_path': '/habitus-zonen/zone',
             'sections': [{'cards': [{'entity': 'light.sample_a'}]}]},
            {'path': 'zone-b', 'subview': True, 'back_path': '/habitus-zonen/zone',
             'sections': [{'cards': [{'entity': 'sensor.sample_b'}]}]},
        ]}


async def main():
    dashboard = Dashboard()
    user = SimpleNamespace(is_admin=False)
    result = await views.structured_dashboard(dashboard, user)
    assert [row['references'] for row in views.subrooms(result, 'habitus-zonen', 'zone')] == [
        ['light.sample_a'], ['sensor.sample_b']]
    assert len(views.zone_summary_refs(result, 'zone')) == 3
    dashboard.config = {'require_admin': True}
    assert await views.structured_dashboard(dashboard, user) is None
    assert await views.structured_dashboard(dashboard, SimpleNamespace(is_admin=True))
    print('PASS: parsed dashboard, nested summary and subrooms, private dashboard gate')


asyncio.run(main())
