"""Read-side coverage contract independent of any Habitus renderer."""
from unittest import TestCase

from pilotsuite.core.habitus_inventory import project_inventory


def project(count, *, source='current'):
    labels, areas, catalog, devices, states = [], [], [], [], {}
    for i in range(count):
        zone = f'zone_{i}'
        labels.append({'label_id': zone})
        areas.append({'area_id': zone, 'labels': [zone]})
        devices.append({'id': f'dev_{i}', 'labels': [zone]})
        for domain, suffix, value, binding in (
            ('binary_sensor', 'anchor', 'off', True), ('sensor', 'zero', '0', True),
            ('automation', 'rule', 'off', True), ('script', 'task', 'unavailable', True),
            ('switch', 'part', 'off', False), ('sensor', 'gap', None, True),
            ('sensor', 'unknown', 'unknown', True), ('sensor', 'opaque', 'private free text', True),
            ('automation', 'area_only', 'on', False),
        ):
            eid = f'{domain}.{suffix}_{i}'
            catalog.append(dict(entity_id=eid, platform='fixture', unique_id=eid, in_registry=True,
                                labels=([zone] if binding else []) + (['habitus_zone'] if suffix == 'anchor' else []),
                                area_id=zone if suffix in ('anchor', 'area_only') else None,
                                device_id=f'dev_{i}' if suffix == 'part' else None,
                                device_class='occupancy' if suffix == 'anchor' else None))
            if value is not None:
                states[eid] = dict(entity_id=eid, state=value, attributes={
                    'device_class': 'illuminance', 'unit_of_measurement': 'lx',
                    'last_triggered': 'not evidence of a run', 'arbitrary': 'private free text'})
    return project_inventory(catalog, areas, [], labels=labels, devices=devices, current_states=states,
                             source_status=source, source_at='2026-01-02T03:04:05+00:00')


class HabitusMemberReadingsTest(TestCase):
    def test_all_zones_count_members_separately_and_read_rules_without_run_claims(self):
        for count in (1, 13):
            data = project(count)
            self.assertEqual(data['total'], count)
            objects = {row['entity_id']: row for row in data['native_objects']}
            for i, zone in enumerate(data['items']):
                index = zone['area_id'].removeprefix('zone_')
                self.assertEqual(zone['member_coverage'], {
                    'status': 'current', 'devices': 1, 'entities': 5, 'automations': 1, 'scripts': 1})
                rule = objects[f'automation.rule_{index}']
                self.assertEqual(rule['reading'], {'state': 'off', 'kind': 'automation_enabled'})
                self.assertEqual(rule['reading_status'], 'reported')
                self.assertEqual(objects[f'script.task_{index}']['reading_status'], 'unavailable')
                self.assertNotIn('reading', objects[f'automation.area_only_{index}'])
                physical = zone['physical_inventory']
                self.assertNotIn('reading', physical['devices'][0])
                parts = {row['id']: row for row in physical['entities']}
                part = parts[f'switch.part_{index}']
                self.assertEqual(part['device_part_reading'], {'state': 'off'})
                self.assertNotIn('reading', part)
                self.assertEqual(parts[f'sensor.zero_{index}']['reading']['state'], '0')
                for name, status in (('gap', 'missing'), ('unknown', 'unknown'), ('opaque', 'unsupported')):
                    self.assertEqual(parts[f'sensor.{name}_{index}']['reading_status'], status)
                self.assertNotIn('private free text', str(physical))
                self.assertNotIn('last_triggered', str(rule))

    def test_fresh_projection_does_not_reuse_states_after_source_loss(self):
        before = project(3)
        failed = project(3, source='unavailable')
        self.assertEqual((failed['source_status'], failed['total'], failed['items'], failed['native_objects']),
                         ('unavailable', None, [], []))
        self.assertEqual(project(3), before)
