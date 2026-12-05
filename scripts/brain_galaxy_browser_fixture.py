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
    asyncio.run(serve(sys.argv[1], 'galaxy'))
