"""Expand the shared stock fixture to exercise a full 13-zone Brain overview."""

import asyncio
import sys

from stock_entry_browser_fixture import SNAPSHOT, serve


if __name__ == '__main__':
    # The stock fixture admits exactly two zones and withholds two conflicting anchors.
    for number in range(3, 14):
        key = f'brain_lab_{number:02}'
        anchor = f'binary_sensor.{key}'
        member = f'sensor.{key}'
        SNAPSHOT['areas'].append({'area_id': key, 'name': f'Laborzone {number:02}', 'labels': [key]})
        SNAPSHOT['labels'].append({'label_id': key, 'name': f'Zonenlabel {number:02}'})
        SNAPSHOT['entities'].extend([
            {'entity_id': anchor, 'name': f'Laborzone {number:02}', 'platform': 'template', 'unique_id': anchor,
             'area_id': key, 'labels': ['habitus_zone', key]},
            {'entity_id': member, 'name': f'Laborsensor {number:02}', 'platform': 'demo',
             'unique_id': member, 'labels': [key]},
        ])
        SNAPSHOT['states'].extend([
            {'entity_id': anchor, 'state': 'off', 'attributes': {'device_class': 'occupancy'}},
            {'entity_id': member, 'state': str(number), 'attributes': {
                'device_class': 'illuminance', 'unit_of_measurement': 'lx'}},
        ])
    # Direct members of one zone; registry names can collide or be absent.
    for device_id, name in [('lab_north', 'Nord'), ('lab_south', 'Süd'),
                            ('lab_long_n', 'Zigbee Klimasensor Gebäude Nord'),
                            ('lab_long_s', 'Zigbee Klimasensor Gebäude Süd'),
                            ('lab_a', 'Modul'), ('lab_b', 'Modul'), ('lab_unnamed', None)]:
        SNAPSHOT['devices'].append({'id': device_id, 'name': name})
    for suffix, name, device_id, value in [
        ('temp_n', 'Temperatur', 'lab_north', '21'), ('temp_s', 'Temperatur', 'lab_south', '22'),
        ('literal', 'Temperatur · Nord', None, '23'),
        ('long_n', 'Durchschnittliche Temperatur im Technikraum', 'lab_long_n', '24'),
        ('long_s', 'Durchschnittliche Temperatur im Technikraum', 'lab_long_s', '25'),
        ('rh_a', 'Feuchte', 'lab_a', '41'), ('rh_b', 'Feuchte', 'lab_b', '42'),
        ('power_a', 'Leistung', None, '51'), ('power_b', 'Leistung', 'lab_unnamed', '52'),
    ]:
        entity_id = f'sensor.{suffix}'
        SNAPSHOT['entities'].append({'entity_id': entity_id, 'name': name, 'platform': 'demo',
                                     'unique_id': entity_id, 'device_id': device_id, 'labels': ['brain_lab_13']})
        kind, unit = {'Temperatur': ('temperature', '°C'), 'Feuchte': ('humidity', '%'),
                      'Leistung': ('power', 'W')}.get(name, ('temperature', '°C'))
        SNAPSHOT['states'].append({'entity_id': entity_id, 'state': value, 'attributes': {
            'device_class': kind, 'unit_of_measurement': unit}})
    asyncio.run(serve(sys.argv[1], 'galaxy'))
