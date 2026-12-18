from unittest import TestCase
from pilotsuite.core.room_controls import annotate


class NativeControlHints(TestCase):
    def fixtures(self):
        lights = ('light.group', 'light.one', 'light.two')
        ids = (*lights,'input_boolean.opt_in','input_boolean.internal')
        def row(eid):
            return dict(id=eid, disabled=False, relations=[dict(kind='native_membership')],
                        reading_status='reported',reading=dict(state='off'))
        zone = dict(status='bound',covered_area_ids=['sample'],physical_inventory=dict(entities=[row(e) for e in ids]))
        devices = [dict(entity_id=e, platform=('group' if e==lights[0] else
                       'input_boolean' if e.startswith('input_boolean.') else 'hue'),
                       labels=['pilotsuite_control'] if e=='input_boolean.opt_in' else []) for e in ids]
        states = [dict(entity_id=e,state='off',attributes={'entity_id':list(lights[1:])} if e==lights[0] else {}) for e in ids]
        return dict(items=[zone]),dict(entities=devices,states=states,zone_panel=True,zone_panel_protocol=2)

    def test_only_direct_nonshared_group_and_explicit_boolean_are_linked(self):
        data,snapshot = self.fixtures()
        annotate(data,snapshot)
        group,_,_,explicit,internal = data['items'][0]['physical_inventory']['entities']
        self.assertTrue(group['native_review'])
        self.assertTrue(explicit['native_review'])
        self.assertNotIn('native_review',internal)

    def test_group_not_linked_with_another_zone_member_or_unknown_state(self):
        for changed in ('shared','unavailable'):
            data,snapshot = self.fixtures()
            zone = data['items'][0]
            if changed=='shared':
                data['items'].append(dict(zone,physical_inventory=dict(entities=[
                    dict(zone['physical_inventory']['entities'][1])])))
            else:
                snapshot['states'][1]['state']='unavailable'
            annotate(data,snapshot)
            self.assertNotIn('native_review',zone['physical_inventory']['entities'][0])

    def test_old_native_panel_does_not_advertise_new_group_or_boolean(self):
        data,snapshot = self.fixtures()
        snapshot.pop('zone_panel_protocol')
        annotate(data,snapshot)
        group,single,_,explicit,_ = data['items'][0]['physical_inventory']['entities']
        self.assertNotIn('native_review',group)
        self.assertNotIn('native_review',explicit)
        self.assertTrue(single['native_review'])
